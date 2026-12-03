/**
 * Cloudflare Pages front door for the TillSnap Worker.
 *
 * The Pages service binding keeps the browser on tillsnap.pages.dev while
 * forwarding the original Request (including its URL and Host) to the
 * application Worker. Auth cookies, OAuth callbacks and Stripe return URLs
 * therefore stay on the public Pages origin.
 */
export default {
  async fetch(request, env) {
    const app = env.TILLSNAP_APP;
    if (!app || typeof app.fetch !== "function") {
      return new Response("TillSnap is starting up. Please try again shortly.", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8", "retry-after": "30" },
      });
    }
    return app.fetch(request);
  },
};
