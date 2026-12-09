import { createHmac, timingSafeEqual } from "node:crypto";
import { deleteCookie, getCookie, setCookie } from "@tanstack/react-start/server";

const COOKIE = "tillsnap_test";
const WEEK = 60 * 60 * 24 * 30;

const ACCOUNTS = [
  { email: "manager@tillsnap.test", password: "tilltest1", id: "test-manager", name: "Test Manager", role: "admin" },
  { email: "staff@tillsnap.test", password: "tilltest1", id: "test-staff", name: "Test Staff", role: "staff" },
] as const;

export type TestAccount = {
  id: string;
  email: string;
  displayName: string;
};

export function isCloudflareWorkers(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

/**
 * Test authentication is never available on Cloudflare Workers, even if
 * VITE_ALLOW_TEST_AUTH=1 is set. Local non-production may opt in with the flag,
 * or defaults on when NODE_ENV is not production and not Workers.
 */
export function testAuthAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  // Unconditional Workers denial — checked first.
  if (isCloudflareWorkers()) return false;
  if (env.NODE_ENV === "production") return false;
  if (env.VITE_ALLOW_TEST_AUTH === "1") return true;
  return env.NODE_ENV !== "production";
}

function secret() {
  const configured = process.env.BETTER_AUTH_SECRET?.trim();
  if (configured && configured !== "tillsnap-set-BETTER_AUTH_SECRET") return configured;
  throw new Error("BETTER_AUTH_SECRET must be set for test sessions");
}

function sign(body: string) {
  return createHmac("sha256", secret()).update(body).digest("hex");
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function matchTestAccount(email: string, password: string) {
  if (!testAuthAllowed()) return undefined;
  return ACCOUNTS.find((account) => account.email === email.trim().toLowerCase() && account.password === password);
}

export function writeTestCookie(userId: string) {
  if (!testAuthAllowed()) return;
  const exp = Date.now() + WEEK * 1000;
  const body = `${userId}.${exp}`;
  setCookie(COOKIE, `${body}.${sign(body)}`, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: WEEK,
  });
}

export function clearTestCookie() {
  deleteCookie(COOKIE, { path: "/" });
}

export function readTestCookie(): TestAccount | null {
  if (!testAuthAllowed()) return null;
  const raw = getCookie(COOKIE);
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length !== 3) return null;
  const [userId, exp, mac] = parts;
  if (!userId || !exp || !mac) return null;
  try {
    if (!safeEqual(sign(`${userId}.${exp}`), mac)) return null;
  } catch {
    return null;
  }
  if (Number(exp) < Date.now()) return null;
  const account = ACCOUNTS.find((item) => item.id === userId);
  if (!account) return null;
  return { id: account.id, email: account.email, displayName: account.name };
}
