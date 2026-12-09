/** Durable Object store — internal Worker-only. Requires X-TillSnap-Store-Secret. */

export function toSqlite(text) {
  return text
    .replace(/now\(\)\s*\+\s*interval '14 days'/gi, "datetime('now', '+14 days')")
    .replace(/date_trunc\(\s*'month'\s*,\s*now\(\)\s*\)/gi, "datetime('now', 'start of month')")
    .replace(/::text/gi, "")
    .replace(/\bnow\(\)/gi, "datetime('now')")
    .replace(
      /coalesce\(sum\(total_pence\) filter \(where method = 'cash'\), 0\)/gi,
      "coalesce(sum(case when method = 'cash' then total_pence else 0 end), 0)",
    )
    .replace(
      /coalesce\(sum\(total_pence\) filter \(where method = 'card'\), 0\)/gi,
      "coalesce(sum(case when method = 'card' then total_pence else 0 end), 0)",
    );
}

function placeholders(text) {
  const numbers = [...text.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
  const highest = numbers.reduce((n, v) => Math.max(n, v), 0);
  let next = text;
  for (let i = highest; i >= 1; i -= 1) next = next.replaceAll(`$${i}`, "?");
  return next;
}

const SCHEMA = `
create table if not exists shops (
  id text primary key,
  name text not null,
  join_code text not null unique,
  created_at text not null default (datetime('now')),
  stripe_customer_id text,
  stripe_subscription_id text,
  billing_status text not null default 'trial',
  payment_due_at text
);
create table if not exists memberships (
  user_id text not null,
  shop_id text not null,
  role text not null,
  created_at text not null default (datetime('now')),
  primary key (user_id, shop_id)
);
create table if not exists products (
  id integer primary key autoincrement,
  shop_id text not null,
  barcode text not null,
  name text not null,
  price_pence integer not null,
  stock integer not null default 0,
  low_stock_at integer not null default 3,
  category text not null default 'Grocery',
  updated_at text not null default (datetime('now')),
  unique (shop_id, barcode)
);
create table if not exists alerts (
  id integer primary key autoincrement,
  shop_id text not null,
  barcode text not null,
  name text not null,
  created_at text not null default (datetime('now')),
  dismissed integer not null default 0
);
create table if not exists sales (
  id integer primary key autoincrement,
  shop_id text not null,
  user_id text not null,
  total_pence integer not null,
  items text not null,
  created_at text not null default (datetime('now')),
  method text not null default 'cash',
  voided integer not null default 0
);
create table if not exists stripe_events (
  id text primary key,
  event_type text not null,
  created_at text not null default (datetime('now'))
);
create table if not exists join_rate_limits (
  key_hash text not null,
  window_start integer not null,
  hits integer not null default 0,
  primary key (key_hash, window_start)
);
`;

function box(value) {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "bigint") return Number(value);
  return value;
}

function runOne(sql, text, params) {
  const cursor = sql.exec(placeholders(toSqlite(text)), ...params.map(box));
  return cursor.toArray().map((row) => {
    const out = {};
    for (const [key, value] of Object.entries(row)) out[key] = value;
    return out;
  });
}

function one(sql, text, params) {
  return runOne(sql, text, params)[0] || null;
}

/** Read-only SQL gate: only SELECT (and WITH ... SELECT). */
function isReadOnlySql(text) {
  const t = String(text).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ").trim();
  if (!t) return false;
  if (/\b(insert|update|delete|drop|alter|attach|detach|pragma|vacuum|reindex|replace|create)\b/i.test(t)) {
    return false;
  }
  return /^\s*(with\b[\s\S]+)?select\b/i.test(t);
}

// Only the authenticated Worker may request a transactional write batch.
// Keep the statement surface deliberately narrow: one parameterized DML
// statement per step, against the app's known tables, with no SQL chaining.
const MUTABLE_TABLES = new Set([
  "shops", "memberships", "products", "alerts", "sales",
  "stripe_events", "join_rate_limits",
]);

export function isAllowedMutationSql(text) {
  const t = String(text).trim();
  if (!t || t.includes(";") || /--|\\*/.test(t)) return false;
  const match = t.match(/^\\s*(insert\\s+into|update|delete\\s+from)\\s+["']?([a-z_][a-z0-9_]*)["']?/i);
  if (!match || !MUTABLE_TABLES.has(match[2].toLowerCase())) return false;

  // A target-table check alone is not enough: INSERT ... SELECT, UPDATE ...
  // FROM, and nested SELECTs could read protected tables while writing an
  // allowlisted one. Ignore SQL string literals, then reject query/join forms.
  const withoutStrings = t.replace(/'(?:''|[^'])*'/g, "''");
  const remainder = withoutStrings.slice(match[0].length);
  if (/\\b(select|with|using|from)\\b/i.test(remainder)) return false;
  return true;
}

function doCheckout(sql, body) {
  const shopId = body.shopId;
  const userId = body.userId;
  const lines = body.lines || [];
  const method = body.method || "cash";
  const cashReceived = body.cashReceivedPence;
  const sold = [];
  let total = 0;
  for (const line of lines) {
    const p = one(
      sql,
      "select name, price_pence, stock from products where shop_id = $1 and barcode = $2 limit 1",
      [shopId, line.barcode],
    );
    if (!p) throw new Error(`Unknown barcode ${line.barcode}`);
    if (Number(p.stock) < line.qty) throw new Error(`${p.name} only has ${p.stock} left.`);
    const updated = one(
      sql,
      "update products set stock = stock - $1, updated_at = datetime('now') where shop_id = $2 and barcode = $3 and stock >= $1 returning stock",
      [line.qty, shopId, line.barcode],
    );
    if (!updated) throw new Error(`${p.name} stock changed under another sale. Retry.`);
    const price = Number(p.price_pence);
    total += price * line.qty;
    sold.push({ barcode: line.barcode, name: p.name, qty: line.qty, pricePence: price });
    if (Number(updated.stock) <= 0) {
      const open = one(
        sql,
        "select id from alerts where shop_id = $1 and barcode = $2 and dismissed = 0 limit 1",
        [shopId, line.barcode],
      );
      if (!open) {
        runOne(sql, "insert into alerts (shop_id, barcode, name) values ($1, $2, $3)", [
          shopId,
          line.barcode,
          p.name,
        ]);
      }
    }
  }
  if (method === "cash" && (cashReceived === undefined || cashReceived === null || cashReceived < total)) {
    throw new Error("Cash received must be at least the sale total.");
  }
  const inserted = one(
    sql,
    "insert into sales (shop_id, user_id, total_pence, items, method) values ($1, $2, $3, $4, $5) returning id",
    [shopId, userId, total, JSON.stringify(sold), method],
  );
  return { totalPence: total, id: Number(inserted?.id ?? 0), method };
}

/** Void a specific sale by id (required). Idempotent if already voided. */
function doVoid(sql, body) {
  const shopId = body.shopId;
  const saleId = Number(body.saleId);
  if (!Number.isInteger(saleId) || saleId <= 0) throw new Error("saleId is required");
  const sale = one(
    sql,
    "select id, items, voided from sales where shop_id = $1 and id = $2 limit 1",
    [shopId, saleId],
  );
  if (!sale) throw new Error("Sale not found in this shop.");
  if (Number(sale.voided) === 1) return { ok: true, already: true, saleId };
  const claimed = one(
    sql,
    "update sales set voided = 1 where id = $1 and shop_id = $2 and voided = 0 returning id",
    [saleId, shopId],
  );
  if (!claimed) return { ok: true, already: true, saleId };
  const items = JSON.parse(sale.items);
  for (const item of items) {
    runOne(
      sql,
      "update products set stock = stock + $1, updated_at = datetime('now') where shop_id = $2 and barcode = $3",
      [item.qty, shopId, item.barcode],
    );
  }
  return { ok: true, already: false, saleId };
}

function doCreateShop(sql, body) {
  const { id, name, joinCode, userId, starter } = body;
  runOne(
    sql,
    "insert into shops (id, name, join_code, billing_status, payment_due_at) values ($1, $2, $3, 'trial', datetime('now', '+14 days'))",
    [id, name, joinCode],
  );
  runOne(sql, "insert into memberships (user_id, shop_id, role) values ($1, $2, 'admin')", [userId, id]);
  for (const [barcode, pname, price, stock, category] of starter || []) {
    runOne(
      sql,
      "insert into products (shop_id, barcode, name, price_pence, stock, category) values ($1, $2, $3, $4, $5, $6)",
      [id, barcode, pname, price, stock, category],
    );
  }
  return { ok: true, id };
}

export class TillSnapStore {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    ctx.blockConcurrencyWhile(() => {
      const sql = ctx.storage.sql;
      for (const statement of SCHEMA.split(";").map((s) => s.trim()).filter(Boolean)) {
        sql.exec(statement);
      }
    });
  }

  assertInternal(request) {
    const expected = this.env.STORE_INTERNAL_SECRET;
    if (!expected || typeof expected !== "string" || expected.length < 16) {
      throw new Error("STORE_INTERNAL_SECRET is not configured");
    }
    const got = request.headers.get("X-TillSnap-Store-Secret") || "";
    if (got !== expected) {
      const err = new Error("Unauthorized store access");
      err.status = 401;
      throw err;
    }
  }

  async fetch(request) {
    try {
      this.assertInternal(request);
      const body = await request.json();
      const sql = this.ctx.storage.sql;
      const op = body.op;

      if (op === "checkout" || op === "void" || op === "createShop") {
        const result = this.ctx.storage.transactionSync(() => {
          if (op === "checkout") return doCheckout(sql, body);
          if (op === "void") return doVoid(sql, body);
          return doCreateShop(sql, body);
        });
        return Response.json({ result });
      }

      // Transactional batches are available only through the authenticated
      // internal operation, never through the public text-query interface.
      if (op === "batch") {
        if (!Array.isArray(body.batch) || body.batch.length < 1 || body.batch.length > 50) {
          return Response.json({ error: "A batch must contain 1 to 50 statements" }, { status: 400 });
        }
        const results = this.ctx.storage.transactionSync(() => body.batch.map((step) => {
          if (!step || typeof step.text !== "string" || !isAllowedMutationSql(step.text)) {
            const err = new Error("Batch contains a disallowed mutation");
            err.status = 403;
            throw err;
          }
          const params = Array.isArray(step.params) ? step.params : [];
          return runOne(sql, step.text, params);
        }));
        return Response.json({ results });
      }

      // Parameterized read-only queries only (no batch mutations via SQL text).
      if (body.text) {
        const text = String(body.text);
        if (!isReadOnlySql(text)) {
          return Response.json({ error: "Only read-only SELECT queries are allowed" }, { status: 403 });
        }
        const params = Array.isArray(body.params) ? body.params : [];
        const rows = runOne(sql, text, params);
        return Response.json({ rows });
      }

      return Response.json({ error: "Unknown store operation" }, { status: 400 });
    } catch (error) {
      const status = error?.status || 400;
      return Response.json(
        { error: error instanceof Error ? error.message : "Store query failed" },
        { status },
      );
    }
  }
}
