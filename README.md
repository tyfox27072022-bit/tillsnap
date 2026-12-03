# TillSnap

Corner-shop till. £5 a month per shop, paid in Stripe.

## Public address

The public site is served at **https://tillsnap.pages.dev** through a Cloudflare Pages front door. The Pages `_worker.js` uses a service binding named `TILLSNAP_APP` to forward requests to the existing `tillsnap` Worker without changing the browser-visible URL. This keeps sign-in cookies and Stripe return links on the Pages address.

The Pages build only needs to publish `scripts/pages-proxy-worker.js` as `_worker.js`:

```bash
mkdir -p dist-pages && cp scripts/pages-proxy-worker.js dist-pages/_worker.js
```

Cloudflare Pages build output directory: `dist-pages`. Configure the `TILLSNAP_APP` service binding to the `tillsnap` Worker in both Preview and Production.

## Cloudflare Worker

The application Worker remains the backend and serves the app assets. Deploy it with:

```bash
npx wrangler deploy
```

Before the shop will open, add these runtime variables and redeploy:

| Name | Value |
| --- | --- |
| `DATABASE_URL` | Postgres connection string |
| `BETTER_AUTH_SECRET` | A long random string |
| `BETTER_AUTH_URL` | `https://tillsnap.pages.dev` |
| `VITE_AUTH_ENABLED` | `true` |
| `STRIPE_SECRET_KEY` | Stripe secret key |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for `https://tillsnap.pages.dev/api/stripe/webhook` |

The card button records a card payment that has already been taken on the shop's separate terminal; TillSnap does not currently process card payments itself.
