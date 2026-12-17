---
status: accepted
date: 2026-10-06
decision-makers: the owner
---

# Sign-in is better-auth, reached through GraphQL, with passwords off

## Context and Problem Statement

The MVP signed in with a hand-rolled magic link whose token was a short-lived JWT. Sessions,
OIDC, API keys and rate limiting would each have been more hand-rolled code. Engrafo ships no
mail provider, so the magic link is written to the log.

## Considered Options

| Option | Why not |
|---|---|
| better-auth, its plugins (magic link, API keys, SSO), called from GraphQL resolvers | Chosen |
| Keep the hand-rolled JWT magic link | Every new way to sign in would be written from scratch |
| better-auth with email and password | No way to prove an address before a password is set on it |

## Decision Outcome

Chosen option: "better-auth through GraphQL", because it brings sessions, magic links, API
keys and OIDC as plugins. `server/src/auth/better-auth.ts::createAuth` builds it once and it
travels on the context. The only REST routes are the two OIDC browser legs. Sessions are
opaque bearer tokens, in memory unless `SESSION_STORE=database`. better-auth's own rate
limiter does not run for `auth.api.*` calls, so the sign-in mutations throttle first.

### Consequences

* Good, because sign-in methods are plugins, not new code.
* Bad, because by default a restart signs everyone out.
* Bad, because the auth tables are better-auth's shape and must be kept out of the GraphQL
  schema (`AUTH_TABLES`).
