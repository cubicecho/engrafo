# Auth and sign-in

Sessions, magic links, OIDC providers and the admin: `server/src/auth/`,
`server/src/sso/`, `server/src/http/sso.ts`.

## `SECURE_LOCAL_NET` is the ecosystem's word for a trusted network

`SECURE_LOCAL_NET` is the ecosystem's word for a trusted network, and here it means
sign-in needs no link: `requestSignIn` returns a live session for whatever address it is
handed, and the login page uses it (`if (result.session)`). `AUTH_MAGIC_LINK=false` is the
older, narrower spelling and still works; `server/src/core/config.ts::magicLinkRequired` is
where the two meet, and the boot warning names whichever one is responsible. Both make an
email address the entire credential, so neither belongs on a reachable instance.

## Auth is better-auth, reached through GraphQL

`server/src/auth/better-auth.ts::createAuth` builds the instance and it travels on the
context (`ctx.auth`); no module imports a global, and the only REST routes are the two
legs of an OIDC sign-in, which cannot be GraphQL because the browser has to be sent
somewhere. Sessions are opaque bearer tokens, held in memory unless
`SESSION_STORE=database`, so a restart signs everyone out by default. The sign-in mutations call `throttle`
first, which counts by client address (`TRUST_PROXY`) and by email
([traps](../traps.md#better-auth-limits-the-wrong-calls)). The `sessions`,
`accounts` and `verifications` tables are excluded from the GraphQL schema in
`server/src/graphql/build-schema.ts`. Passwords are off: with no mail provider there is no way to
prove an address before a password is set on it.

## OIDC providers are `@better-auth/sso` rows, kept by `@cubicecho/better-auth-oidc-pairing`

OIDC providers are `@better-auth/sso` rows, kept by
`@cubicecho/better-auth-oidc-pairing` (`oidcPairingPlugins` in `server/src/auth/better-auth.ts`).
There are two kinds, listed together: the one the environment names (`OIDC_ISSUER`,
`OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_CLIENT_AUTH`, `OIDC_NAME`), kept as the
`oidc` row and shown as `ENV`, and up to `AUTH_DEFAULTS.oidcMaxProviders` paired from a
setup URL (`<issuer>#setup=<token>&name=<name>`) and shown as `PAIRED`. The plugin
registers Engrafo by Dynamic Client Registration (RFC 7591), deletes the client at the
provider on unpair (RFC 7592) and forgets the row even when the provider is unreachable.
The setup token is never logged or stored. Rules that are easy to break:

- **The instance is built once, at boot, and never rebuilt.** A pairing is a row
  the plugin reads per sign-in. There is no `AuthHost`: everything takes the one
  `Auth`. `server/src/index.ts` calls `auth.api.listOidcProviders` once after building it,
  because building reads nothing: a bad table or a clashing `oidc` row stops the
  boot rather than the first sign-in.
- **`pinned` (the environment's provider) is passed only by `server/src/index.ts`.** Left
  out, the plugin leaves the `oidc` row alone; `null` deletes it. So any other
  instance (a test's, a script's, anything built only to describe the schema)
  leaves `pinned` out, or it would delete the real one's row. In tests, every
  instance on one database agrees on it (`createTestAuth(db, { pinned })`).
- **The redirect URI is `<APP_URL>/api/auth/sso/callback/<providerId>`**
  (`oidcRedirectUri()` for the environment's). It was `/api/auth/callback/oidc`
  under genericOAuth, and no alias can keep it: sso sends the new one as
  `redirect_uri`. `server/src/index.ts` logs the URI to register (`[sso]`) when
  `OIDC_ISSUER` is set.
- **A client secret is required.** `@better-auth/sso` has no public-client auth,
  so preflight refuses `OIDC_ISSUER` without `OIDC_CLIENT_SECRET`.
- **A sign-in starts at `/api/auth/oidc-pairing/sign-in/<id>`** and comes back
  to the callback above (`server/src/http/sso.ts` hands both to `auth.handler` at the
  address the browser used, mounted before the static handler). It ends on
  `/auth/sso?token=…` with a one-time token, never a session cookie; the app
  spends it with `verifyOneTimeToken` (the plugin's `verifyOidcSignIn`). A
  failure lands on `/login?error=<code>`, with better-auth's
  `error_description` when it has one.
- **Anything that builds a URL gets `server/src/http/forwarded.ts::forwardedHeaders`**,
  passed `ctx.origin`: pairing, which registers the redirect URI, and the two
  browser legs ([traps](../traps.md#yogas-headers-are-not-headers)).
- **Who may pair is `server/src/auth/admin.ts::mayChangeSignIn`**, which the plugin asks
  with the session it reads from the request's headers: the admin at any time,
  or anyone while there are no accounts, but only inside the setup window
  (`AUTH_DEFAULTS.ssoSetupWindowMinutes` from `startedAt`, captured first in
  `server/src/index.ts`). Past it, the login page says to restart or to sign in by link and
  pair from Settings. Tests send a real session (`createSessionToken`), not only
  a `userId`.
- **The plugin's refusals are mapped in `server/src/sso/resolvers.ts::pairingError`**,
  with its code as `extensions.reason`: `NOT_ALLOWED_TO_PAIR` and
  `SET_BY_ENVIRONMENT` are FORBIDDEN (`SETUP_WINDOW_CLOSED` when there are no
  accounts), `ALREADY_PAIRED` and `TOO_MANY_PROVIDERS` CONFLICT,
  `NO_SUCH_PROVIDER` NOT_FOUND, `RATE_LIMITED` TOO_MANY_REQUESTS, the rest
  BAD_USER_INPUT.
- **Names**: the plugin names a new OIDC account `name`, else
  `preferred_username`, else the address's local part. Nothing in Engrafo's
  `user.create` hooks fills a name in first; one that did would have to leave a
  blank name alone on `/sso/` paths.
- **An address a provider vouches for signs in to the account that has it**
  (the plugin sets `requireLocalEmailVerified: false`), so every provider can
  sign in as anyone it vouches for, which is why pairing is the admin's.
- **`oidc_settings` is read only by the boot move** (`server/src/sso/migrate.ts`): a
  pairing kept the old way moves its client to the new callback at the provider
  (RFC 7592, on the origin it was paired on) and becomes a provider row, beside
  the environment's if there is one (`providerIdFor` never hands out `oidc`). A
  provider that refuses leaves the instance to pair again; one that can't be
  reached keeps the row for the next start. The table is dropped in a later
  release.
- `sso_providers` and `oidc_settings` hold client secrets, so both are in
  `SERVER_TABLES`, out of the GraphQL schema, and in the tenancy test's
  exclusions. The drizzle adapter maps `ssoProvider` onto `sso_providers`.

## The first account is the admin

`users.is_admin` is set by better-auth's `user.create.after` hook through
`claimFirstAdmin`, which only succeeds while no admin exists; the migration made the
oldest existing account the admin. The admin pairs and unpairs in Settings → Sign-in.
While there are no accounts at all, anyone may pair from the login page's "Set up sign-in"
tab, within the setup window, so whoever installs Engrafo can set sign-in up before there
is an admin to ask.
