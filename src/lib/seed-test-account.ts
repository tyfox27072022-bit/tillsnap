import { createServerFn } from "@tanstack/react-start";

export const TEST_MANAGER_EMAIL = "manager@tillsnap.test";
export const TEST_STAFF_EMAIL = "staff@tillsnap.test";
export const TEST_PASSWORD = "tilltest1";

export function allowSeed(env: NodeJS.ProcessEnv = process.env): boolean {
  const onWorkers =
    typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
  // Unconditional Workers denial — checked first, ignores VITE_ALLOW_TEST_AUTH.
  if (onWorkers) return false;
  if (env.NODE_ENV === "production") return false;
  if (env.VITE_ALLOW_TEST_AUTH === "1") return true;
  return env.NODE_ENV !== "production";
}

export const prepareTestAccounts = createServerFn({ method: "GET" }).handler(async () => {
  if (!allowSeed()) {
    return { ready: false as const, reason: "test seeding disabled in this environment" };
  }
  try {
    const { seedTestAccounts } = await import("./seed-test-account.server");
    await seedTestAccounts();
    return { ready: true as const };
  } catch {
    return { ready: false as const };
  }
});
