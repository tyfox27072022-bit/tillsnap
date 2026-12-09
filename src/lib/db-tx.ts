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
 * - Workers DO: POST { batch: [...] } → SQLite BEGIN/COMMIT/ROLLBACK
 * - Neon: single client BEGIN/COMMIT/ROLLBACK
 * - PGLite: pg.transaction
 */
export async function withTransaction<T>(
  build: (run: (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>,
): Promise<T> {
  if (onWorkers() && !hasDatabaseUrl()) {
    const steps: Step[] = [];
    const results: Record<string, unknown>[][] = [];
    let idx = 0;
    const run = async (text: string, params: unknown[] = []) => {
      steps.push({ text, params });
      // Results filled after batch executes; intermediate reads need sequential batching.
      // For DO we execute the whole batch at the end — so build must only collect steps
      // that do not depend on prior RETURNING for control flow beyond index order.
      // Practical pattern: collect all steps, then one batch; RETURNING values available after.
      return [] as Record<string, unknown>[];
    };
    // Two-phase is awkward for CAS. Prefer single batch built by caller via runBatch.
    void build;
    void idx;
    void results;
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
    // Fallback: sequential under withTransaction-style for non-workers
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
  const env = (globalThis as typeof globalThis & { __TILLSNAP_ENV?: { TILLSNAP?: StoreBinding } }).__TILLSNAP_ENV;
  const binding = env?.TILLSNAP;
  if (!binding) throw new Error("The live shop store is not connected yet. Redeploy TillSnap.");
  const stub = binding.get(binding.idFromName("tillsnap"));
  const res = await stub.fetch("https://store/sql", {
    method: "POST",
    body: JSON.stringify({ batch: steps }),
  });
  const json = (await res.json()) as { results?: Record<string, unknown>[][]; error?: string };
  if (!res.ok) throw new Error(json.error || "Shop store transaction failed");
  return json.results ?? [];
}

export async function sqlQuery(text: string, params: unknown[] = []) {
  const sql = await getSql();
  return sql.query(text, params);
}
