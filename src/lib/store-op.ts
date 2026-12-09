function onWorkers(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

function hasDatabaseUrl(): boolean {
  return Boolean(typeof process !== "undefined" && process.env.DATABASE_URL?.trim());
}

/** Invoke a named atomic operation on the TillSnap Durable Object. */
export async function storeOp<T>(op: string, body: Record<string, unknown>): Promise<T> {
  if (!(onWorkers() && !hasDatabaseUrl())) {
    throw new Error("storeOp is only available on the Cloudflare Durable Object path");
  }
  type StoreBinding = {
    idFromName: (name: string) => unknown;
    get: (id: unknown) => { fetch: (input: string, init?: RequestInit) => Promise<Response> };
  };
  const env = (globalThis as typeof globalThis & { __TILLSNAP_ENV?: { TILLSNAP?: StoreBinding } })
    .__TILLSNAP_ENV;
  const binding = env?.TILLSNAP;
  if (!binding) throw new Error("The live shop store is not connected yet. Redeploy TillSnap.");
  const stub = binding.get(binding.idFromName("tillsnap"));
  const res = await stub.fetch("https://store/sql", {
    method: "POST",
    body: JSON.stringify({ op, ...body }),
  });
  const json = (await res.json()) as { result?: T; error?: string };
  if (!res.ok) throw new Error(json.error || "Shop store operation failed");
  return json.result as T;
}

export function useDurableStore(): boolean {
  return onWorkers() && !hasDatabaseUrl();
}
