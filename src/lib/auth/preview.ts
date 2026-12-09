/**
 * Shared LIVE-PREVIEW OAuth client identifier (server-only).
 *
 * The preview OAuth client secret is deliberately NOT stored in source control.
 * To enable broker federation in a local preview, inject
 * GROK_AUTH_CLIENT_ID and GROK_AUTH_CLIENT_SECRET through the local environment.
 * The default preview client ID is public; its secret must remain private.
 */
export const PREVIEW_CLIENT_ID = "grok_preview";

/** The shared auth broker issuer (OIDC discovery lives under it). */
export const GROK_ISSUER_DEFAULT = "https://auth.grok.me";

/**
 * Host patterns whose callbacks the preview client accepts. Better Auth derives
 * the live preview's real origin from the request host and validates it against
 * this list (wildcard-matched), so the OAuth redirect URI is the concrete
 * https://<preview-host>/api/auth/oauth2/callback/... address.
 */
export const PREVIEW_ALLOWED_HOSTS = ["*.grok-sandbox.com"] as const;
