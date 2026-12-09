function onWorkers(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

function hasDatabaseUrl(): boolean {
  return Boolean(typeof process !== "undefined" && process.env.DATABASE_URL?.trim());
}

function storeSecret(): string {
  const env = (globalThis as typeof globalThis & {
    __TILLSNAP_ENV?: { STORE_INTERNAL_SECRET?: string; TILLSNAP?: unknown };
  }).__TILLSNAP_ENV;
  const secret = env?.STORE_INTERNAL_SECRET || process.env.STORE_INTERNAL_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("STORE_INTERNAL_SECRET must be configured for Durable Object access");
  }
  return secret;
}

function binding() {
  type StoreBinding = {
    idFromName: (name: string) => unknown;
    get: (id: unknown) => { fetch: (input: string, init?: RequestInit) => Promise<Response> };
  };
  const env = (globalThis as typeof globalThis & { __TILLSNAP_ENV?: { TILLSNAP?: StoreBinding } })
    .__TILLSNAP_ENV;
  const b = env?.TILLSNAP;
  if (!b) throw new Error("The live shop store is not connected yet. Redeploy TillSnap.");
  return b;
}

/** Invoke a named atomic operation on the TillSnap Durable Object. */
export async function storeOp<T>(op: string, body: Record<string, unknown>): Promise<T> {
  if (!(onWorkers() && !hasDatabaseUrl())) {
    throw new Error("storeOp is only available on the Cloudflare Durable Object path");
  }
  const b = binding();
  const stub = b.get(b.idFromName("tillsnap"));
  const res = await stub.fetch("https://store/sql", {
    method: "POST",
    headers: { "X-TillSnap-Store-Secret": storeSecret(), "Content-Type": "application/json" },
    body: JSON.stringify({ op, ...body }),
  });
  const json = (await res.json()) as { result?: T; error?: string };
  if (!res.ok) throw new Error(json.error || "Shop store operation failed");
  return json.result as T;
}

/** Read-only parameterized query through the DO (SELECT only). */
export async function storeQuery<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  if (!(onWorkers() && !hasDatabaseUrl())) {
    throw new Error("storeQuery is only available on the Cloudflare Durable Object path");
  }
  const b = binding();
  const stub = b.get(b.idFromName("tillsnap"));
  const res = await stub.fetch("https://store/sql", {
    method: "POST",
    headers: { "X-TillSnap-Store-Secret": storeSecret(), "Content-Type": "application/json" },
    body: JSON.stringify({ text, params }),
  });
  const json = (await res.json()) as { rows?: T[]; error?: string };
  if (!res.ok) throw new Error(json.error || "Shop store query failed");
  return json.rows ?? [];
}

export function useDurableStore(): boolean {
  return onWorkers() && !hasDatabaseUrl();
}
