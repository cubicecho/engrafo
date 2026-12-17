# MCP

What an MCP client may read at `/mcp`, and with which key: `server/src/mcp/`,
`server/src/api-keys/`.

## `/mcp` reads only shared folders, with an API key, never a session

A folder's `mcp_enabled` shares it and every folder inside it; `server/src/mcp/access.ts::loadMcpAccess` is the one place that rule is written, and every tool reads it afresh per
call, so turning a folder off takes effect on the next call. The top level is never
shared. Paths run from the top through unshared folders too, matched ignoring case, and an
unshared or missing path answers the same "not in a shared folder". The endpoint is
`@cubicecho/mcp-host`'s Streamable HTTP door (`server/src/mcp/endpoint.ts::createMcpEndpoint`):
one factory built at boot, a server per request, 2026-07-28 clients and 2025-era ones
(statelessly) on the same URL. The key is checked in the route in front of the door, and
its owner reaches `register` through a `WeakMap` keyed on the request. It is mounted with
`app.all` before the static handler, closed on shutdown before the pool, and is not
GraphQL: there is no context, so `requireAuth` never sees a key, and only a session can
call `createApiKey` — a key cannot mint its successor. Keys are better-auth's api-key
plugin (`engr_` prefix, `apikeys` table in `AUTH_TABLES`, out of the GraphQL schema),
stored in Postgres whatever `SESSION_STORE` says, and minted with `rateLimitEnabled:
false` ([traps](../traps.md#better-auth-limits-the-wrong-calls)). `SECURE_LOCAL_NET`
does not waive the key: the key is what says whose archive it is. The four tools are
read-only. `searchDocuments` takes `folderIds` for this door.
