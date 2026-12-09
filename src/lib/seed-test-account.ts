import { createServerFn } from "@tanstack/react-start";

export const TEST_MANAGER_EMAIL = "manager@tillsnap.test";
export const TEST_STAFF_EMAIL = "staff@tillsnap.test";
export const TEST_PASSWORD = "tilltest1";

function allowSeed(): boolean {
  if (process.env.VITE_ALLOW_TEST_AUTH === "1") return process.env.NODE_ENV !== "production";
  const onWorkers =
    typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
  if (onWorkers) return false;
  return process.env.NODE_ENV !== "production";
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
