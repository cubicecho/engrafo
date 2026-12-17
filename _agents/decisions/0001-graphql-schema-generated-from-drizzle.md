---
status: accepted
date: 2026-09-15
decision-makers: the owner
---

# The GraphQL schema is generated from the Drizzle schema, with every generated write off

## Context and Problem Statement

Every table needs reads with filters, ordering and relations, scoped to the caller. Writing
those resolvers by hand for each table is most of an API's code. But every write in Engrafo
is a step in a lifecycle (a document without its object in the bucket is not a document), so
a generic insert or update would let a client skip the step.

## Considered Options

| Option | Why not |
|---|---|
| `@vantreeseba/drizzle-graphql` `buildSchema` for reads, generated writes off, hand-written mutations | Chosen |
| Hand-written resolvers for everything | Most of the code would be CRUD that the schema already describes |
| Generated reads and writes | A client could insert a document with no object, or change a server-owned column |

## Decision Outcome

Chosen option: "generated reads, generated writes off", because reads are the same for every
table and writes never are. `server/src/graphql/tenancy.ts::features` turns off insert,
update, updateMany and delete; `server/src/graphql/build-schema.ts` adds an empty `Mutation`
root for the hand-written mutations to extend. A table with no entry in `db/src/relations.ts`
gets no relation fields.

### Consequences

* Good, because adding a column exposes it, with filters, and no resolver is written.
* Good, because the only mutations are the ones that keep a lifecycle.
* Bad, because a read the generator cannot express (merge suggestions, search, duplicates)
  has to leave the generated schema and be written by hand.
* Revisit if the generator can no longer scope a read, or the hand-written reads outnumber
  the generated ones.
