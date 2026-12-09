import test from "node:test";
import assert from "node:assert/strict";

// Mirror production gate from src/lib/test-session.server.ts after Workers-first fix.
function testAuthAllowed(env, onWorkers) {
  if (onWorkers) return false;
  if (env.NODE_ENV === "production") return false;
  if (env.VITE_ALLOW_TEST_AUTH === "1") return true;
  return env.NODE_ENV !== "production";
}

function allowSeed(env, onWorkers) {
  if (onWorkers) return false;
  if (env.NODE_ENV === "production") return false;
  if (env.VITE_ALLOW_TEST_AUTH === "1") return true;
  return env.NODE_ENV !== "production";
}

test("Workers with no flags → deny", () => {
  assert.equal(testAuthAllowed({ NODE_ENV: "development" }, true), false);
  assert.equal(allowSeed({ NODE_ENV: "development" }, true), false);
});

test("Workers with VITE_ALLOW_TEST_AUTH=1 → still deny", () => {
  assert.equal(testAuthAllowed({ NODE_ENV: "development", VITE_ALLOW_TEST_AUTH: "1" }, true), false);
  assert.equal(allowSeed({ NODE_ENV: "development", VITE_ALLOW_TEST_AUTH: "1" }, true), false);
});

test("production with flag → deny", () => {
  assert.equal(testAuthAllowed({ NODE_ENV: "production", VITE_ALLOW_TEST_AUTH: "1" }, false), false);
  assert.equal(allowSeed({ NODE_ENV: "production", VITE_ALLOW_TEST_AUTH: "1" }, false), false);
});

test("local development with flag → allow", () => {
  assert.equal(testAuthAllowed({ NODE_ENV: "development", VITE_ALLOW_TEST_AUTH: "1" }, false), true);
  assert.equal(allowSeed({ NODE_ENV: "development", VITE_ALLOW_TEST_AUTH: "1" }, false), true);
});

test("local development without flag → allow (non-production default)", () => {
  assert.equal(testAuthAllowed({ NODE_ENV: "development" }, false), true);
  assert.equal(allowSeed({ NODE_ENV: "development" }, false), true);
});
