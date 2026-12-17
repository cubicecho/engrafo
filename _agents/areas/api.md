# API and boot

How the GraphQL API is built and scoped, and how the server boots and stops:
`server/src/graphql/`, `server/src/http/`, `server/src/index.ts`.

## The GraphQL schema is generated from the Drizzle schema

There are no hand-written CRUD resolvers: `buildSchema(db, config)` from
`@vantreeseba/drizzle-graphql` produces queries, filters, aggregates and relation fields
for every table in `db/src/relations.ts`. Adding a column is all it takes to expose it.

- **`db/src/relations.ts`, not `db/src/schema.ts`, is what the library reads.** A table with no
  entry there gets no relation fields.
- **Every generated write is off.** `server/src/graphql/tenancy.ts::features` disables insert,
  update, updateMany and delete, because every write here is a step in a
  lifecycle — a document without an object in the bucket is not a document. That
  leaves the generated schema with no `Mutation` type at all, so
  `server/src/graphql/build-schema.ts::withMutationRoot` adds an empty one before the SDL
  extensions can extend it.
- **Only what CRUD cannot express gets a resolver.** Those live in
  each concept's `server/src/<concept>/resolvers.ts` (`server/src/auth/`, `server/src/documents/`) and are applied by `server/src/graphql/build-schema.ts` in order.
- **Ids are `UUID`, not `ID`.** The generated scalar, and what hand-written SDL
  has to declare too, or a variable will not typecheck against it.

## Every table needs a `scope` entry

`server/src/graphql/tenancy.ts` maps each table to a `RowScope` that is ANDed into the SQL
of every generated read. A table missing from `scope` is visible across tenants, and
nothing else in the code will say so. `server/src/__tests__/graphql/tenancy.test.ts` fails when you forget — do not
delete the test to make it pass.

## The app is built in one place and booted in another

`server/src/http/app.ts::createApp` returns the Express app with everything it needs handed
to it and nothing listening; `server/src/index.ts` is the only file that opens a port, a connection
or a signal handler. That split is what lets `server/src/__tests__/http/app.test.ts` run the real app on a
random port. There is no CORS: the server serves its own client, so the API is
same-origin, and Yoga's default of answering every origin is turned off in
`server/src/graphql/handler.ts`.

## Boot waits, shutdown drains

`waitForDatabase` runs before `migrate`, so a compose stack whose Postgres is still
starting does not crash-loop the server. On SIGTERM or SIGINT, `stopOnSignals` stops
accepting connections, waits for the watched folder to put down the file it is filing,
calls `pipeline.stop()` — new runs resolve without starting, and a step cut off mid-run is
not recorded as failed, so `resume()` picks it up on the next boot — then closes the
database. `/healthz` answers 503 while the database is unreachable, which is what the
image's healthcheck reads.

## `UNAUTHENTICATED` means the session expired

The client drops its token on it and redirects to `/login`. A bad magic link is
`BAD_USER_INPUT` — it must not sign anyone out.

## Report `NOT_FOUND`, never `FORBIDDEN`

A row the caller does not own answers `NOT_FOUND`: [decision
0006](../decisions/0006-not-found-never-forbidden.md), the [domain model's
invariants](../domain-model.md#invariants) and the [conventions' house
rules](../conventions.md#house-rules). Tunables, `process.env`, errors and log tags are
house rules there too.
