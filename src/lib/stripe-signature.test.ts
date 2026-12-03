import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { validStripeSignature } from "./stripe-signature.ts";

const now = 1_800_000_000_000;
const secret = "whsec_test_secret";
const payload = JSON.stringify({ id: "evt_test", type: "invoice.paid" });

function header(body = payload, timestamp = Math.floor(now / 1000)) {
  const signature = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `t=${timestamp},v1=${signature}`;
}

test("accepts a valid Stripe signature", () => {
  assert.equal(validStripeSignature(payload, header(), secret, now), true);
});

test("rejects a modified payload", () => {
  assert.equal(validStripeSignature(`${payload} `, header(), secret, now), false);
});

test("rejects an expired timestamp", () => {
  assert.equal(validStripeSignature(payload, header(payload, Math.floor(now / 1000) - 301), secret, now), false);
});

test("rejects malformed signatures and missing timestamps", () => {
  assert.equal(validStripeSignature(payload, "t=abc,v1=xyz", secret, now), false);
  assert.equal(validStripeSignature(payload, "v1=deadbeef", secret, now), false);
});
