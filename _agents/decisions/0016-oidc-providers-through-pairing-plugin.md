---
status: accepted
date: 2026-11-29
decision-makers: the owner
---

# OIDC providers are kept by the pairing plugin, registered by Dynamic Client Registration

## Context and Problem Statement

A self-hoster wants to sign in through their own identity provider without copying client ids
and secrets between two admin screens. Engrafo kept one provider in `oidc_settings`, under a
callback path that `@better-auth/sso` does not use.

## Considered Options

| Option | Why not |
|---|---|
| `@better-auth/sso` rows kept by `@cubicecho/better-auth-oidc-pairing`, paired from a setup URL | Chosen |
| Keep the one provider in `oidc_settings` | One provider, and its own code to keep |
| Environment variables only | The client has to be registered by hand at the provider |

## Decision Outcome

Chosen option: "the pairing plugin", because it registers Engrafo at the provider (RFC 7591),
deletes the client on unpair (RFC 7592), and is shared with the org's other apps. The
environment's provider is kept as the `oidc` row; up to `oidcMaxProviders` more are paired
from Settings by the admin, or from the login page before the first account within the setup
window. `server/src/sso/migrate.ts` moves a pairing kept the old way at boot.

### Consequences

* Good, because pairing is one pasted URL.
* Bad, because the redirect URI changed to `/api/auth/sso/callback/<providerId>`, and
  every provider can sign in as any address it vouches for, so pairing is the admin's.
* Revisit when `oidc_settings` is dropped.
