# TillSnap

Corner-shop till. £20 per shop per month after a 14-day free trial.

## Public address

The public site is served at **https://tillsnap.pages.dev** through a Cloudflare Pages front door. The Pages `_worker.js` uses a service binding named `TILLSNAP_APP` to forward requests to the existing `tillsnap` Worker without changing the browser-visible URL. This keeps sign-in cookies and Stripe return links on the Pages address.

The Pages build publishes `scripts/pages-proxy-worker.js` as `_worker.js`:

```bash
mkdir -p dist-pages && cp scripts/pages-proxy-worker.js dist-pages/_worker.js
```

Cloudflare Pages build output directory: `dist-pages`. The `TILLSNAP_APP` service binding points to the `tillsnap` Worker in Preview and Production.

## Payments

TillSnap uses Stripe-hosted Checkout for a **£20 GBP recurring monthly subscription per shop**. Shop managers start checkout from Settings or the payment warning. Stripe hosts the card form; the app never handles card numbers.

The Worker needs these Cloudflare secrets before live subscription checkout can work:

| Secret | Purpose |
| --- | --- |
| `STRIPE_SECRET_KEY` | Stripe server-side API access |
| `STRIPE_WEBHOOK_SECRET` | Verify signed Stripe events |
| `STRIPE_PORTAL_CONFIGURATION_ID` | TillSnap-specific customer billing portal configuration |

Optional Worker variable:

| Variable | Purpose |
| --- | --- |
| `STRIPE_PRICE_ID` | Existing active GBP 2000p/month recurring Price. If omitted, Checkout uses the £20/month recurring inline price data. |

Configure a Stripe webhook endpoint at:

`https://tillsnap.pages.dev/api/stripe/webhook`

Subscribe it to:
- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `invoice.paid`
- `invoice.payment_failed`
- `invoice.payment_action_required`
- `customer.subscription.updated`
- `customer.subscription.deleted`

The webhook signature is verified, events are recorded to prevent repeat processing, and shop access is synchronised from subscription and invoice events. Managers can open Stripe's Customer Portal from Settings to update payment methods or cancel.

Do not put Stripe keys in GitHub, source code, browser variables, or chat messages. Add them only as Cloudflare Worker secrets. Use test-mode credentials for testing and live-mode credentials only when ready to charge customers. VAT/tax collection is not enabled by this integration; confirm the business's VAT obligations separately before enabling tax collection.

## Cloudflare Worker

The application Worker is the backend and serves the app assets. Deploy it with:

```bash
npx wrangler deploy
```

## Production configuration status

- `BETTER_AUTH_SECRET`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_PORTAL_CONFIGURATION_ID` are stored securely as Cloudflare Worker secrets.
- `STRIPE_SECRET_KEY` is still required for live Checkout and Customer Portal API calls; add it as a Worker secret before accepting subscriptions.
- TillSnap's shop data is stored in its Durable Object. Better Auth uses the existing Cloudflare D1 database `tillsnap-auth` through the `TILLSNAP_AUTH_DB` binding declared in `wrangler.jsonc`; a separate `DATABASE_URL` is not required.
- Stripe checkout code and webhook endpoint are implemented, but the Stripe API and webhook secrets must be configured in Cloudflare before a customer can complete a real payment.

The card button inside the till records a card sale already taken on the shop's separate card terminal; it does not charge a shopper's card. The £20 monthly subscription is a separate Stripe-hosted payment.
