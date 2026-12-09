import { getSql } from "./db";

type Step = { text: string; params: unknown[] };

function onWorkers(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

function hasDatabaseUrl(): boolean {
  return Boolean(typeof process !== "undefined" && process.env.DATABASE_URL?.trim());
}

/**
 * Run a list of parameterized SQL statements as one atomic unit.
 * - Workers DO: POST { op: 'batch', batch: [...] } → SQLite transactionSync
 * - Neon: single client BEGIN/COMMIT/ROLLBACK
 * - PGLite: pg.transaction
 */
export async function withTransaction<T>(
  build: (run: (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>,
): Promise<T> {
  if (onWorkers() && !hasDatabaseUrl()) {
    void build;
    throw new Error("Use runBatch() on Workers for transactional multi-step SQL");
  }

  if (hasDatabaseUrl()) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL!.trim() });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const run = async (text: string, params: unknown[] = []) => {
        const res = await client.query(text, params);
        return res.rows as Record<string, unknown>[];
      };
      const value = await build(run);
      await client.query("COMMIT");
      return value;
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
      await pool.end();
    }
  }

  // PGLite
  const { getPglite } = await import("./db");
  const pg = await getPglite();
  return pg.transaction(async (tx) => {
    const run = async (text: string, params: unknown[] = []) => {
      const res = await tx.query(text, params);
      return res.rows as Record<string, unknown>[];
    };
    return build(run);
  });
}

/** Workers DO: execute an ordered batch atomically; returns per-step row arrays. */
export async function runBatch(steps: Step[]): Promise<Record<string, unknown>[][]> {
  if (!(onWorkers() && !hasDatabaseUrl())) {
    const out: Record<string, unknown>[][] = [];
    await withTransaction(async (run) => {
      for (const s of steps) out.push(await run(s.text, s.params));
    });
    return out;
  }
  type StoreBinding = {
    idFromName: (name: string) => unknown;
    get: (id: unknown) => { fetch: (input: string, init?: RequestInit) => Promise<Response> };
  };
  const env = (globalThis as typeof globalThis & {
    __TILLSNAP_ENV?: { TILLSNAP?: StoreBinding; STORE_INTERNAL_SECRET?: string };
  }).__TILLSNAP_ENV;
  const binding = env?.TILLSNAP;
  if (!binding) throw new Error("The live shop store is not connected yet. Redeploy TillSnap.");
  const secret = env?.STORE_INTERNAL_SECRET || process.env.STORE_INTERNAL_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("STORE_INTERNAL_SECRET must be configured for Durable Object access");
  }
  const stub = binding.get(binding.idFromName("tillsnap"));
  const res = await stub.fetch("https://store/sql", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-TillSnap-Store-Secret": secret },
    body: JSON.stringify({ op: "batch", batch: steps }),
  });
  const json = (await res.json()) as { results?: Record<string, unknown>[][]; error?: string };
  if (!res.ok) throw new Error(json.error || "Shop store transaction failed");
  return json.results ?? [];
}

export async function sqlQuery(text: string, params: unknown[] = []) {
  const sql = await getSql();
  return sql.query(text, params);
}
