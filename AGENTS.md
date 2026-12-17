# AGENTS.md — Engrafo

## Project Overview

Engrafo is a minimal self-hostable document archive — a very small Paperless-ngx.
You upload a file, it lands in an S3-compatible bucket, a pipeline runs over it,
the text it extracts goes to a second bucket, and the metadata lives in Postgres.
One monorepo (npm workspaces) with three packages — `app/` (frontend), `server/`
(GraphQL API and the pipeline), `db/` (schema and connection) — and one container
serves all of it.

Search is hybrid and local: an embedding model on the CPU and Postgres full-text
search, over passages of each document's text. Documents are filed in nested
folders, drawn as a tree in the sidebar, and a folder the user shares is
readable by an MCP client at `/mcp`. There is no tagging, no correspondents, no mail
ingestion. Those are what Paperless is for.

## Project notes

- [Vision](_agents/vision.md): what this is for, and what it won't do.
- [Domain model](_agents/domain-model.md): concepts, actors, invariants, glossary.
- [Map](_agents/map.md): where things are, and where it runs.
- [Decisions](_agents/decisions/): why things are the way they are.
- [Conventions](_agents/conventions.md): where this project differs from the shared
  coding standards. These override them.
- [Traps](_agents/traps.md): read before changing storage, OCR and the Docker image,
  reads of `documents` or passages, boot, the test setup, or the app shell.
- [Ledger](_agents/coding-standards-todos.md): open findings from the standards pass.

## Tech Stack

| Layer    | Technology                                                    |
| -------- | ------------------------------------------------------------- |
| Frontend | React 19, Vite 7, react-router, Apollo Client 4               |
| UI       | Tailwind CSS v4, cubeui (shadcn registry), TanStack Form      |
| API      | graphql-yoga 5 on Express 5, GraphQL                          |
| Database | Drizzle ORM + PostgreSQL (`postgres-js`)                      |
| Storage  | `@aws-sdk/client-s3` against RustFS, MinIO, AWS S3, B2, R2 or any S3-compatible bucket (`S3_PROVIDER`) |
| OCR      | `ocrmypdf` (Tesseract + Ghostscript), shelled out to; optionally a vision model over `@cubicecho/agent-core` |
| Search   | pgvector + Postgres full-text, `@huggingface/transformers` running granite-embedding-small (ONNX, CPU) |
| Testing  | Vitest, PGlite as an in-memory Postgres fixture, Storybook + Playwright |
| Linting  | Biome (formatter + linter)                                    |
| Runtime  | Node.js 26, ESM (`"type": "module"` throughout)               |

## Project Structure

Packages, every source folder, entry points, outside systems, generated paths and
deployment are in [the map](_agents/map.md), including why `docker-compose.quickstart.yml`
is a published artifact and which registry is primary.

## Commands

```bash
npm run dev              # server (3004) + Vite dev server (3000, proxies /graphql and the OIDC routes)
npm run db:up            # Postgres on ${DEV_BIND:-127.0.0.1}:5436, RustFS on 9000/9001
npm run db:generate      # new migration from a schema change
npm run db:migrate       # apply migrations
npm run codegen          # GraphQL types for both server and app
npm run check            # codegen + biome + tsc --noEmit, all three workspaces
npm test                 # Vitest — node, dom and storybook projects
npm run storybook        # Storybook on 6006
npm run build-storybook  # Static Storybook to app/storybook-static
docker build --target test -t engrafo-test . && docker run --rm engrafo-test   # the suite, with OCR installed
```

`npm run check` is the gate. Run it before saying a change is done.

## Rules that carry weight

**The tree is in the sidebar.** `ArchiveSidebarSection` is mounted by
`AppLayout` on every signed-in page and is the one reader of `useArchive` that
polls (the sidebar is hidden under `md` by CSS, not unmounted). The documents
page draws a second `ArchiveTree` under `md` only, from the same query and
cache. A folder's "Upload here" navigates to `/?into=<id>`, which is where the
upload panel's folder lives. A mutation outside the tree that removes a row
refetches `Archive`; one that returns the changed fields updates it by id.

**`PageLayout width="full"` pads nothing.** cubeui's chassis puts `px-4` on the
body only with the `page` and `prose` columns, so every full-width page passes
`FULL_WIDTH_BODY` (`lib/page.ts`) in `contentClassName`.

**Settings and the document page are tabs in the query string.** `?tab=` on
both, a `Link` per tab, so a tab can be linked and survives a reload; an
unknown tab (or Sign-in for a non-admin) opens the first. The document page is
Preview / Text / History (the pipeline timeline), with the alerts above the
tabs and Receipt and Details beside them; a type the preview card does not
frame has no Preview tab and opens on Text. From `lg` up the Preview and
Text cards run to the bottom of the window (`FILL_AT_LG` in `lib/page.ts`, on
every element between the scrolling body and the iframe or the text's scroll box),
and the text scrolls inside one box whichever way it is drawn; below `lg` the
columns stack and both keep a fixed height, so the cards beside them stay in reach.

**An empty state means the server said "none", never that we failed to ask.**
`LoadState` takes the failure rung before the empty one, and `queryLike()` in
`app/src/lib/query.ts` reports pending and error only while there is nothing on
screen — so a poll that fails does not replace a good list with an error card.

**The list polls only while something is moving.** Both pages start a 3s poll
when a document is `uploaded` or `processing` and stop otherwise. There is no
subscription: the pipeline runs inside the server process and says nothing until
it is asked.

**The browser is not in a secure context.** Use `clientId()` (`app/src/lib/id.ts`), not
`crypto.randomUUID()`; see [traps](_agents/traps.md).

**The chrome is cubeui's chrome.** `SidebarLayout` with a `Sidebar` in it, the
palette from `app/cubeui-tokens.css`, and the registry's components for
everything a page is made of. `index.css` adds nothing of its own beyond the
`dark` variant and the base border and body colours. The sibling apps are on the
same registry, so they read as one set of tools without anything being copied
between them — a change to how the shell *looks* is a change upstream, not here.

**Write cubeui the way cubeui is written.** No `children` on its components:
nodes go in props ending in `Slot`, words go in `title`, `description`, `label`
and `content`. An icon-only button is a `Button` in an `icon*` size with an
`aria-label` (it will not typecheck without one), and it shows a tooltip only
when given a `hint`; a destructive one is a `ConfirmButton` whose description
says what is lost. Forms are TanStack Form through `useAppForm` (`login.tsx`,
and `rename-document-dialog.tsx`). A `form.SubmitButton` in a dialog's footer takes
no `onClick` ([traps](_agents/traps.md)). Colours in app code are cubeui's token names — `foreground`,
`secondary`, `positive`, `warning`, `negative`, `info`, `hover`, `active` — and
"muted" is an opacity (`text-foreground/60`), not a token; the shadcn alias
names (`muted-foreground`, `destructive`, `accent`) appear only in vendored
files. Load the `cubeui` skill before adding or updating a registry item.

**The shell owns the sidebar; pages own their headers.** `AppLayout`
(`app/src/components/layouts/app-layout.tsx`) wraps everything inside
`RequireAuth`, so "signed in" and "has the sidebar" cannot drift apart — and
`/login` and `/auth/verify`, which have nothing to navigate to, are a
`CenteredCardLayout` each. Pages keep using `PageLayout` inside it, at
`width="full"`: every page fills the space beside the sidebar rather than
sitting in a capped column. Adding a screen means a route in
`main.tsx` and an entry in `NAV_ITEMS`.

Three things about that shell that are easy to break:

- **`h-svh`, and `min-h-0` all the way down** ([traps](_agents/traps.md)).
- **Below `md` the sidebar is replaced by a bar, and the bar is 320px wide on a
  small phone.** It holds the two nav icons and sign-out and nothing else. The
  compact `ThemePicker` is in the sidebar's foot but not in the bar, because it
  does not fit; the `Narrow` story asserts the bar does not overflow.
- **The theme is applied in `index.html`, not in React** ([traps](_agents/traps.md)).

**The theme has three states, not two.** `system`, `light`, `dark` — a device
preference, stored by cubeui under `cubeui-theme`, never on the account, which
is why `ThemePicker` works signed out and sits on the login card too. `system`
is the default and it is *live*: `ThemeSync` in `main.tsx` calls
`useThemePreference()` for as long as the app is mounted, so flipping the OS
between light and dark repaints without a reload. The picker is a radiogroup of
three rather than a sun/moon toggle because an icon cannot say which of three
states it is in.

**`app/src/components/ui/` is vendored.** Those files come from the cubeui
registry and are kept as published, so `shadcn add` can update them.
`biome.json` turns the linter and the formatter off for them rather than letting
anyone edit them into compliance. The cubeui shells one level up (`page-layout.tsx`,
`load-state.tsx`, …) are the same deal.

## Stories are the frontend tests

There is no headless-Chrome script in this repo. A story is a component with its
data already decided, so the thing that used to need a browser driver and a real
login is now a file next to the component, and `@storybook/addon-vitest` runs
every one of them as a test. Writing a story and writing a test are the same act:
a story without a `play` function is a picture, and pictures do not fail CI.

**Stories live next to the component.** `upload-panel.tsx` and
`upload-panel.stories.tsx` in the same folder, so a component that changes shape
and the story claiming it still works show up in the same diff.

**Nothing under `components/ui/`.** That tree is vendored from cubeui and
shadcn. Stories for it belong upstream where the component is maintained, not in
a copy of it. cubeui has its own Storybook.

**Two ways to give a story a server**, both under `parameters.apolloClient`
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

Every story gets an `ApolloProvider` either way, even with no mocks at all —
every screen renders under one, so a story without it fails on `useMutation` at
the top of the component rather than on the assertion it was written for. A
fresh client per story, so nothing inherits the previous story's cache.

The SDL a `resolvers` story builds its server from is
`app/src/__generated__/schema.graphql`, emitted by the `schema-ast` codegen
plugin and imported with Vite's `?raw`. Stories run in a browser, where
`../../server/…` is not a path Vite will serve.

**There is a mock bucket.** `putFile` does a real `XMLHttpRequest` PUT, and
mocking the GraphQL either side of it leaves exactly the interesting part
untested. `app/.storybook/mock-bucket.ts` is a Vite middleware answering
`/__mock-bucket/ok` with 204 and `/__mock-bucket/denied` with 403, so the upload
panel's whole path — presign, PUT, progress, complete — is a story. It is
registered twice: `viteFinal` in `main.ts` for the dev server, and again in
`app/vitest.config.ts`, because the addon does not carry it across.

**Accessibility failures are test failures.** `a11y: { test: 'error' }`.
Collecting a report nobody reads is not a check.

**Three vitest projects, and the order matters.** `node` and `dom` run first, `storybook`
last and alone; see [traps](_agents/traps.md).

## Code style

- Biome, single quotes, 2-space indent, 120 columns, trailing commas. `npm run check` applies the safe fixes; CI runs `npx biome ci .`, which writes nothing.
- No comments in `biome.json` ([traps](_agents/traps.md)).
- `server/` and `db/` have no build step: Node 26 strips the types as it loads
  each file, with no flag. So **relative imports there carry an explicit `.ts`
  extension**, and the same Node major runs in dev, CI and the image
  (`node:26-slim`). `app/` is
  bundled by Vite and omits it.
- Never add `--preserve-symlinks`, and keep `import './core/preflight.ts';` first in
  `server/src/index.ts` ([traps](_agents/traps.md)).
- Comments explain *why*. The code already says what.

## Generated output

`server/__generated__/`, `app/src/__generated__/` and `.env` are never committed.
Run `npm run codegen` after any schema change; CI regenerates from scratch.

## Git conventions

- Conventional Commits (`feat:`, `fix:`, `chore:`, …). semantic-release reads them.
- **Do not add `Co-Authored-By` trailers.**
- Never commit `.env`, generated code, or `node_modules`.
