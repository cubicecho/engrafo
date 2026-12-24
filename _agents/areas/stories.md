# Stories

Stories are the frontend tests: `app/src/**/*.stories.tsx`, `app/.storybook/`,
`app/vitest.config.ts`.

There is no headless-Chrome script in this repo. A story is a component with its data
already decided, so the thing that used to need a browser driver and a real login is now a
file next to the component, and `@storybook/addon-vitest` runs every one of them as a
test. Writing a story and writing a test are the same act: a story without a `play`
function is a picture, and pictures do not fail CI.

## Stories live next to the component

`app/src/components/domain/upload-panel.tsx` and `app/src/components/domain/upload-panel.stories.tsx` in the same folder, so a component that
changes shape and the story claiming it still works show up in the same diff.

## Nothing under `app/src/components/ui/`

That tree is vendored from cubeui and shadcn. Stories for it belong upstream where the
component is maintained, not in a copy of it. cubeui has its own Storybook.

## Two ways to give a story a server

Two ways to give a story a server, both under `parameters.apolloClient`
(`app/.storybook/graphql.tsx`), because stories ask two different questions:

- `mocks` — Apollo's own `MockedProvider`, an exact request paired with an exact
  response. Reach for it when the *request* is the subject: this click sends
  `completeDocumentUpload` with this id. It fails loudly on a request it was not
  told about, which is the point.
- `resolvers` — a `graphql-mocks` server executing against the app's own copy of
  the printed SDL. Reach for it when the *page* is the subject and the queries
  are an implementation detail. It is also the only one of the two that catches
  schema drift: a resolver returning a field the server no longer has fails
  here, not in production.

Every story gets an `ApolloProvider` either way, even with no mocks at all — every screen
renders under one, so a story without it fails on `useMutation` at the top of the
component rather than on the assertion it was written for. A fresh client per story, so
nothing inherits the previous story's cache.

The SDL a `resolvers` story builds its server from is
`app/src/__generated__/schema.graphql`, emitted by the `schema-ast` codegen plugin and
imported with Vite's `?raw`. Stories run in a browser, where `../../server/…` is not a
path Vite will serve.

## There is a mock bucket

`putFile` does a real `XMLHttpRequest` PUT, and mocking the GraphQL either side of it
leaves exactly the interesting part untested. `app/.storybook/mock-bucket.ts` is a Vite
middleware answering `/__mock-bucket/ok` with 204 and an `ETag`, `/__mock-bucket/no-etag` with 204 and
none, `/__mock-bucket/denied` with 403 and `/__mock-bucket/hangs` never, so
the upload panel's whole path — presign, PUT, progress, complete — is a story. It is
registered twice: `app/.storybook/main.ts::viteFinal` for the dev server, and again in
`app/vitest.config.ts`, because the addon does not carry it across.

## Accessibility failures are test failures

`a11y: { test: 'error' }`. Collecting a report nobody reads is not a check.

## Three vitest projects, and the order matters

`node` and `dom` run first, `storybook` last and alone; see [traps](../traps.md).
