import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("TillSnap production auth uses explicit origins and bounded credentials", async () => {
  const source = await readFile(new URL("../src/lib/auth/server.ts", import.meta.url), "utf8");
  const login = await readFile(new URL("../src/routes/login.tsx", import.meta.url), "utf8");

  assert.doesNotMatch(source, /disableOriginCheck\s*:\s*true/);
  assert.doesNotMatch(source, /sameHostOrigin|LIVE_HOSTS/);
  assert.match(source, /const trustedOrigins = \(\) =>/);
  assert.match(source, /https:\/\/tillsnap\.pages\.dev/);
  assert.match(source, /ipAddressHeaders: \["cf-connecting-ip"\]/);
  assert.match(source, /"\/sign-in\/email": \{ window: 60, max: 5 \}/);
  assert.match(source, /"\/sign-up\/email": \{ window: 3600, max: 3 \}/);
  assert.match(source, /minPasswordLength: 12, maxPasswordLength: 128/);
  assert.match(source, /storage: "database"/);
  assert.match(source, /modelName: "rateLimit"/);
  assert.doesNotMatch(source, /PREVIEW_CLIENT_SECRET/);
  assert.match(source, /const grokClientSecret = env\("GROK_AUTH_CLIENT_SECRET"\);/);
  assert.match(login, /minLength=\{mode === "up" \? 12 : 8\}/);
});

test("TillSnap Pages edge adds security headers without blocking its barcode camera", async () => {
  const { default: worker } = await import("../scripts/pages-proxy-worker.js");
  let forwarded;
  const request = new Request("https://tillsnap.pages.dev/api/auth/get-session");
  const response = await worker.fetch(request, {
    TILLSNAP_APP: {
      fetch: async (incoming) => {
        forwarded = incoming;
        return new Response("ok", { headers: { "cache-control": "public, max-age=60" } });
      },
    },
  });

  assert.equal(forwarded.url, request.url);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(response.headers.get("permissions-policy"), "camera=(self), microphone=(), geolocation=()");
  assert.equal(response.headers.get("strict-transport-security"), "max-age=31536000; includeSubDomains");
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("TillSnap startup fallback also carries security headers", async () => {
  const { default: worker } = await import("../scripts/pages-proxy-worker.js");
  const response = await worker.fetch(new Request("https://tillsnap.pages.dev/"), {});
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("strict-transport-security"), "max-age=31536000; includeSubDomains");
});
