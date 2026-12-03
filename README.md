# TillSnap

Corner-shop till. £5 a month per shop after a 14-day trial.

## Public address

The public site is served at **https://tillsnap.pages.dev** through a Cloudflare Pages front door. The Pages `_worker.js` uses a service binding named `TILLSNAP_APP` to forward requests to the existing `tillsnap` Worker without changing the browser-visible URL. This keeps sign-in cookies and Stripe return links on the Pages address.

The Pages build publishes `scripts/pages-proxy-worker.js` as `_worker.js`:

```bash
mkdir -p dist-pages && cp scripts/pages-proxy-worker.js dist-pages/_worker.js
```

Cloudflare Pages build output directory: `dist-pages`. The `TILLSNAP_APP` service binding points to the `tillsnap` Worker in Preview and Production.

## Payments

TillSnap uses Stripe-hosted Checkout for a **£5 GBP recurring monthly subscription per shop**. Shop managers start checkout from Settings or the payment warning. Stripe hosts the card form; the app never handles card numbers.

The Worker needs these Cloudflare secrets:

| Secret | Purpose |
| --- | --- |
| `STRIPE_SECRET_KEY` | Stripe server-side API access |
| `STRIPE_WEBHOOK_SECRET` | Verify signed Stripe events |

Optional Worker variable:

| Variable | Purpose |
| --- | --- |
| `STRIPE_PRICE_ID` | Existing active GBP 500p/month recurring Price. If omitted, Checkout uses the same £20/month recurring inline price data. |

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

- `BETTER_AUTH_SECRET` is already stored securely as a Cloudflare Worker secret.
- TillSnap's app data and auth database are backed by its Cloudflare Durable Object/PGlite setup; a separate `DATABASE_URL` is optional, not a prerequisite for this Stripe flow.
- Stripe checkout code and webhook endpoint are implemented, but the Stripe API and webhook secrets must be configured in Cloudflare before a customer can complete a real payment.

The card button inside the till records a card sale already taken on the shop's separate card terminal; it does not charge a shopper's card. The £20 monthly subscription is a separate Stripe-hosted payment.
