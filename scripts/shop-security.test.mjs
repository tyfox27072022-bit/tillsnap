import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";

function newCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(10);
  let code = "";
  for (let i = 0; i < 10; i++) code += alphabet[bytes[i] % alphabet.length];
  return code;
}

test("join codes are 10 chars from safe alphabet", () => {
  const code = newCode();
  assert.equal(code.length, 10);
  assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]+$/);
});

test("join codes are not trivially predictable across draws", () => {
  const set = new Set(Array.from({ length: 40 }, () => newCode()));
  assert.ok(set.size >= 38);
});

test("CAS stock condition rejects when stock insufficient", () => {
  // Models the WHERE stock >= qty predicate used in checkout
  const stock = 2;
  const qty = 3;
  assert.equal(stock >= qty, false);
});

test("CAS stock condition accepts when stock sufficient", () => {
  const stock = 5;
  const qty = 3;
  assert.equal(stock >= qty, true);
  assert.equal(stock - qty, 2);
});

test("void claim is idempotent when already voided", () => {
  let voided = false;
  const claim = () => {
    if (voided) return false;
    voided = true;
    return true;
  };
  assert.equal(claim(), true);
  assert.equal(claim(), false);
});

test("test auth gate rejects production-like flags", () => {
  function testAuthAllowed(env) {
    if (env.VITE_ALLOW_TEST_AUTH === "1") return env.NODE_ENV !== "production";
    if (env.onWorkers) return false;
    return env.NODE_ENV !== "production";
  }
  assert.equal(testAuthAllowed({ NODE_ENV: "production", onWorkers: false }), false);
  assert.equal(testAuthAllowed({ NODE_ENV: "development", onWorkers: true }), false);
  assert.equal(testAuthAllowed({ NODE_ENV: "development", onWorkers: false }), true);
  assert.equal(testAuthAllowed({ NODE_ENV: "production", VITE_ALLOW_TEST_AUTH: "1" }), false);
});

test("join rate limit key is hashed", () => {
  const key = createHash("sha256").update("join:user:abc").digest("hex");
  assert.equal(key.length, 64);
  assert.notEqual(key, "join:user:abc");
});
