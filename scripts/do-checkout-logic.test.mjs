import test from "node:test";
import assert from "node:assert/strict";

/** In-memory SQLite-like store modeling DO transactionSync semantics. */
function makeDb() {
  const products = new Map();
  const sales = [];
  let nextSale = 1;
  return {
    seed(barcode, stock, price, name = barcode) {
      products.set(barcode, { name, price_pence: price, stock });
    },
    transactionSync(fn) {
      const snap = {
        products: new Map([...products.entries()].map(([k, v]) => [k, { ...v }])),
        sales: sales.map((s) => ({ ...s })),
        nextSale,
      };
      try {
        return fn({
          getProduct(b) {
            return products.get(b);
          },
          cas(b, qty) {
            const p = products.get(b);
            if (!p || p.stock < qty) return null;
            p.stock -= qty;
            return p.stock;
          },
          insertSale(items, total) {
            const id = nextSale++;
            sales.push({ id, items, total, voided: false });
            return id;
          },
          voidLast() {
            const sale = [...sales].reverse().find((s) => !s.voided);
            if (!sale) throw new Error("no sale");
            if (sale.voided) return { already: true };
            sale.voided = true;
            for (const it of sale.items) {
              const p = products.get(it.barcode);
              p.stock += it.qty;
            }
            return { already: false };
          },
          fail() {
            throw new Error("injected failure");
          },
        });
      } catch (e) {
        products.clear();
        for (const [k, v] of snap.products) products.set(k, v);
        sales.length = 0;
        sales.push(...snap.sales);
        nextSale = snap.nextSale;
        throw e;
      }
    },
    stock(b) {
      return products.get(b)?.stock;
    },
    saleCount() {
      return sales.filter((s) => !s.voided).length;
    },
  };
}

test("checkout commits stock and sale together", () => {
  const db = makeDb();
  db.seed("A", 5, 100);
  db.transactionSync((tx) => {
    assert.equal(tx.cas("A", 2), 3);
    tx.insertSale([{ barcode: "A", qty: 2 }], 200);
  });
  assert.equal(db.stock("A"), 3);
  assert.equal(db.saleCount(), 1);
});

test("injected failure rolls back stock", () => {
  const db = makeDb();
  db.seed("A", 5, 100);
  assert.throws(() =>
    db.transactionSync((tx) => {
      tx.cas("A", 2);
      tx.fail();
    }),
  );
  assert.equal(db.stock("A"), 5);
  assert.equal(db.saleCount(), 0);
});

test("concurrent-style sequential checkouts cannot oversell", () => {
  const db = makeDb();
  db.seed("A", 3, 100);
  let ok = 0;
  for (let i = 0; i < 5; i++) {
    try {
      db.transactionSync((tx) => {
        if (tx.cas("A", 2) === null) throw new Error("no stock");
        tx.insertSale([{ barcode: "A", qty: 2 }], 200);
      });
      ok++;
    } catch {
      /* expected */
    }
  }
  assert.equal(ok, 1);
  assert.equal(db.stock("A"), 1);
});

test("void restores stock atomically with void flag", () => {
  const db = makeDb();
  db.seed("A", 5, 100);
  db.transactionSync((tx) => {
    tx.cas("A", 2);
    tx.insertSale([{ barcode: "A", qty: 2 }], 200);
  });
  db.transactionSync((tx) => tx.voidLast());
  assert.equal(db.stock("A"), 5);
  assert.equal(db.saleCount(), 0);
});

test("double void is idempotent", () => {
  const db = makeDb();
  db.seed("A", 5, 100);
  db.transactionSync((tx) => {
    tx.cas("A", 1);
    tx.insertSale([{ barcode: "A", qty: 1 }], 100);
  });
  db.transactionSync((tx) => tx.voidLast());
  assert.throws(() => db.transactionSync((tx) => tx.voidLast()));
  assert.equal(db.stock("A"), 5);
});
