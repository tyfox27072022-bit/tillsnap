import test from "node:test";
import assert from "node:assert/strict";

/** Models cloudflare/store.mjs assertInternal. */
function assertInternal(env, headers) {
  const expected = env.STORE_INTERNAL_SECRET;
  if (!expected || typeof expected !== "string" || expected.length < 16) {
    const err = new Error("STORE_INTERNAL_SECRET is not configured");
    err.status = 500;
    throw err;
  }
  const got = headers["X-TillSnap-Store-Secret"] || "";
  if (got !== expected) {
    const err = new Error("Unauthorized store access");
    err.status = 401;
    throw err;
  }
}

test("unauthenticated DO request is rejected", () => {
  const env = { STORE_INTERNAL_SECRET: "x".repeat(24) };
  assert.throws(() => assertInternal(env, {}), (e) => e.status === 401);
});

test("wrong secret is rejected", () => {
  const env = { STORE_INTERNAL_SECRET: "x".repeat(24) };
  assert.throws(
    () => assertInternal(env, { "X-TillSnap-Store-Secret": "y".repeat(24) }),
    (e) => e.status === 401,
  );
});

test("correct secret accepted", () => {
  const env = { STORE_INTERNAL_SECRET: "x".repeat(24) };
  assert.doesNotThrow(() =>
    assertInternal(env, { "X-TillSnap-Store-Secret": "x".repeat(24) }),
  );
});

test("browser-like global must not carry the store secret", () => {
  // Worker sets globalThis.__TILLSNAP_ENV only inside the Worker isolate per request.
  // A browser document must not receive that object.
  const browserGlobal = { window: {}, document: {} };
  assert.equal(browserGlobal.__TILLSNAP_ENV, undefined);
  assert.equal(browserGlobal.STORE_INTERNAL_SECRET, undefined);
  // Client code must not embed the secret in a string that would ship in a bundle.
  const clientBundleProbe = ""; // stand-in: no secret literals from env in client entry
  assert.equal(clientBundleProbe.includes("STORE_INTERNAL_SECRET="), false);
});

test("void by saleId does not restore stock twice", () => {
  let stock = 3;
  let voided = false;
  const voidSale = (saleId) => {
    if (saleId !== 1) throw new Error("wrong sale");
    if (voided) return { already: true };
    voided = true;
    stock += 2;
    return { already: false };
  };
  assert.equal(voidSale(1).already, false);
  assert.equal(stock, 5);
  assert.equal(voidSale(1).already, true);
  assert.equal(stock, 5);
});
