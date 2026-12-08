/**
 * Cloudflare Pages front door for the TillSnap Worker.
 *
 * The Pages service binding keeps the browser on tillsnap.pages.dev while
 * forwarding the original Request (including its URL and Host) to the
 * application Worker. Auth cookies, OAuth callbacks and Stripe return URLs
 * therefore stay on the public Pages origin.
 */
function withSecurityHeaders(response, request) {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Permitted-Cross-Domain-Policies", "none");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  // TillSnap scans barcodes with the device camera, but does not need
  // microphone or geolocation access.
  headers.set("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
  if (new URL(request.url).protocol === "https:") {
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (new URL(request.url).pathname.startsWith("/api/")) {
    headers.set("Cache-Control", "no-store");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env) {
    const app = env.TILLSNAP_APP;
    const response = !app || typeof app.fetch !== "function"
      ? new Response("TillSnap is starting up. Please try again shortly.", {
          status: 503,
          headers: { "content-type": "text/plain; charset=utf-8", "retry-after": "30" },
        })
      : await app.fetch(request);
    return withSecurityHeaders(response, request);
  },
};
