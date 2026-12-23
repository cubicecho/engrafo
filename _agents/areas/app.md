# App

The web client's shell, pages, polling and cubeui: `app/src/`.

## The tree is in the sidebar

`ArchiveSidebarSection` is mounted by `AppLayout` on every signed-in page and is the one
reader of `useArchive` that polls (the sidebar is hidden under `md` by CSS, not
unmounted). The documents page draws a second `ArchiveTree` under `md` only, from the same
query and cache. A folder's "Upload here" navigates to `/?into=<id>`, which is where the
upload panel's folder lives. A mutation outside the tree that removes a row refetches
`Archive`; one that returns the changed fields updates it by id.

## `PageLayout width="full"` pads nothing

Every full-width page passes `app/src/lib/page.ts::FULL_WIDTH_BODY` in `contentClassName`; see
[traps](../traps.md#a-full-width-page-runs-to-the-edge).

## Settings and the document page are tabs in the query string

`?tab=` on both, a `Link` per tab, so a tab can be linked and survives a reload; an
unknown tab (or Sign-in for a non-admin) opens the first. The document page is Preview /
Text / Tables / History (the pipeline timeline), with the alerts above the tabs and Receipt
and Details beside them; a type the preview card does not frame has no Preview tab and opens
on Text. The Tables tab shows only when the text has tables, when reading them failed (it
says why), or while they are read if the link asks for it. From `lg` up the Preview and Text
cards run to the bottom of the window (`app/src/lib/page.ts::FILL_AT_LG`, on every element
between the scrolling body and the iframe or the text's scroll box), and the text scrolls
inside one box whichever way it is drawn;
below `lg` the columns stack and both keep a fixed height, so the cards beside them stay
in reach.

## An empty state means the server said "none", never that we failed to ask

`LoadState` takes the failure rung before the empty one, and `app/src/lib/query.ts::queryLike` reports pending and error only while there is nothing on screen —
so a poll that fails does not replace a good list with an error card.

## The list polls only while something is moving

Both pages start a 3s poll when a document is `uploaded` or `processing` and stop
otherwise. There is no subscription: the pipeline runs inside the server process and says
nothing until it is asked.

## The browser is not in a secure context

A LAN address over plain HTTP is not one, so `crypto.randomUUID`, `crypto.subtle` and
`navigator.clipboard` are undefined there, while dev on `localhost` has them. Use
`app/src/lib/id.ts::clientId`, not `crypto.randomUUID()`, and feature-check the rest in
`app/src/lib/`. Biome's `noJsRestrictedProperties` (an override in `biome.json`) refuses all
three in `app/` outside `app/src/lib/id.ts`. It is a nursery rule, so a Biome upgrade may
rename it.

## The chrome is cubeui's chrome

`SidebarLayout` with a `Sidebar` in it, the palette from `app/cubeui-tokens.css`, and the
registry's components for everything a page is made of. `app/src/index.css` adds nothing of its
own beyond the `dark` variant and the base border and body colours. The sibling apps are
on the same registry, so they read as one set of tools without anything being copied
between them — a change to how the shell *looks* is a change upstream, not here.

## Write cubeui the way cubeui is written

No `children` on its components: nodes go in props ending in `Slot`, words go in `title`,
`description`, `label` and `content`. An icon-only button is a `Button` in an `icon*` size
with an `aria-label` (it will not typecheck without one), and it shows a tooltip only when
given a `hint`; a destructive one is a `ConfirmButton` whose description says what is
lost. Forms are TanStack Form through `useAppForm` (`app/src/routes/login.tsx`, and
`app/src/components/domain/rename-document-dialog.tsx`). A `form.SubmitButton` in a dialog's footer takes no
`onClick` ([traps](../traps.md)). Colours in app code are cubeui's token names —
`foreground`, `secondary`, `positive`, `warning`, `negative`, `info`, `hover`, `active` —
and "muted" is an opacity (`text-foreground/60`), not a token; the shadcn alias names
(`muted-foreground`, `destructive`, `accent`) appear only in vendored files. Load the
`cubeui` skill before adding or updating a registry item.

## The shell owns the sidebar; pages own their headers

`app/src/components/layouts/app-layout.tsx::AppLayout` wraps everything inside
`RequireAuth`, so "signed in" and "has the sidebar" cannot drift apart — and `/login` and
`/auth/verify`, which have nothing to navigate to, are a `CenteredCardLayout` each. Pages
keep using `PageLayout` inside it, at `width="full"`: every page fills the space beside
the sidebar rather than sitting in a capped column. Adding a screen means a route in
`app/src/main.tsx` and an entry in `NAV_ITEMS`.

Three things about that shell that are easy to break:

- **`h-svh`, and `min-h-0` all the way down** ([traps](../traps.md)).
- **Below `md` the sidebar is replaced by a bar, and the bar is 320px wide on a
  small phone.** It holds the two nav icons and sign-out and nothing else. The
  compact `ThemePicker` is in the sidebar's foot but not in the bar, because it
  does not fit; the `Narrow` story asserts the bar does not overflow.
- **The theme is applied in `index.html`, not in React** ([traps](../traps.md)).

## The theme has three states, not two

`system`, `light`, `dark` — a device preference, stored by cubeui under `cubeui-theme`,
never on the account, which is why `ThemePicker` works signed out and sits on the login
card too. `system` is the default and it is *live*: `app/src/main.tsx::ThemeSync` calls
`useThemePreference()` for as long as the app is mounted, so flipping the OS between light
and dark repaints without a reload. The picker is a radiogroup of three rather than a
sun/moon toggle because an icon cannot say which of three states it is in.

## `app/src/components/ui/` is vendored

Those files come from the cubeui registry and are kept as published, so `shadcn add` can
update them. `biome.json` turns the linter and the formatter off for them rather than
letting anyone edit them into compliance. The cubeui shells one level up
(`app/src/components/page-layout.tsx`, `app/src/components/load-state.tsx`, …) are the same deal.
