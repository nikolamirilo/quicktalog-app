Status: in progress (code complete 2026-12-02, awaiting a TEST browser check)

# Builder autosave conflicts, one editor at a time, logo labels

**Spec:** the owner-reviewed Claude doc "Builder: autosave race and logo labels"; plain-language version in [OVERVIEW.md](OVERVIEW.md). Branch `fix/autosave-issue` from `test`.

## Findings

The owner saw "Changed somewhere else" and then Chrome's "Reload site? Changes you made may not be saved" with only one builder open. Two of the builder's own writes move `catalogue_drafts.updated_at` without the builder adopting the new value, so its next save fails the `where updated_at = base` check in `saveOwnedDraft`:

1. **Hidden tab (1a).** `visibilitychange: hidden` sent the draft with `sendBeacon`; the reply was never read, and the pending debounce (or Preview's own `flush`, which runs right after `window.open`) then saved with the old base. Reproduced in a unit test: `beacon: T0 -> T1`, then `autosave: refused (base T0, stored T1)`.
2. **Publish (1b).** `publishCatalogue` rewrites the draft through `writeOwnedDraft` (new `now()`) and returned only `success`. The builder kept the pre-publish base; the first edit after Publish was refused. Reproduced in the same test.
3. **Two editors (1c).** A real second tab or device saved until one was refused, with Reload as the only way out. Owner's call: no simultaneous editing; show that someone is in the editor and allow a takeover, saving everything done before it.

## Changes

| # | Task | Files |
|---|---|---|
| 1 | Publish returns `draftUpdatedAt`; `status.markPublished(ts)` adopts it | `actions/catalogue.ts`, `useBuilderActions.ts`, `hooks/useAutosave.ts` |
| 2 | One save queue; hidden tab saves through the queue with a `keepalive` fetch to the draft route and adopts the reply; `sendBeacon` only on `pagehide`/unmount; skip a draft already sent | `hooks/useAutosave.ts`, `api/catalogue/draft/route.ts` |
| 3 | Editor record in Redis (`builder:editor:{userId}:{name}`, TTL 120s, a `:takeover` key for the requester); check-in every 10s; takeover waits up to 20s (at once if the holder is silent 30s); `updateCatalogue(..., editorSessionId)` refuses a builder that was taken over (`takenOver`), checked before `withUser`; release route for `pagehide` | `lib/catalogue/editor-lease.ts`, `lib/catalogue/device-label.ts`, `actions/editor.ts`, `api/catalogue/editor/release/route.ts`, `constants/builder.ts` |
| 4 | `useEditorSession` + `EditorTakeoverDialog`: "Open somewhere else" (Take over / Go back), the wait, "Opened somewhere else" (Take back / Go to dashboard); autosave `paused` while another builder holds it; latest draft loaded after a takeover; `NavigationGuard` no longer arms on a conflict | `hooks/useEditorSession.ts`, `builder/EditorTakeoverDialog.tsx`, `builder/CatalogueBuilder.tsx` |
| 5 | Logo labels: "Header logo" / "Footer logo", General description, "Upload a logo in General", manual | `logo/LogoSection.tsx`, `GeneralTab.tsx`, `manual/screens/ChromeScreen.tsx`, `content/manual/catalogue-chrome.tsx` |
| 6 | Docs and skill | `docs/architecture/builder.md` (Saving), `.claude/skills/data-revalidation`, `.claude/CLAUDE.md` (Redis row) |

## Decisions

- **Redis for the editor record**, not a column: it expires by itself, no migration, no `@quicktalog/common` release. Redis down = nobody kept out; the timestamp check still guards.
- **Takeover waits for the editor's save**, up to 20s; silent 30s means no wait (a hidden tab already saved on hide).
- **Label is browser + device** from the User-Agent, derived on the server.
- **Sentence case**: "Header logo", "Footer logo".
- **Known gap:** an offline device cannot answer; its last 1.5s of edits are not fetched.

## Tests

- `tests/unit/hooks/autosave-race.test.tsx`: hidden tab, Preview + hidden together, first change after Publish, beacon only when unsaved, `takenOver` stops without retry, `paused`.
- `tests/unit/hooks/useEditorSession.test.tsx`: editing, busy -> take over -> waiting -> editing + load, handover saves then releases, taken over while away (saved / unsaved), Redis down, release on close.
- `tests/unit/lib/catalogue/editor-lease.test.ts` (in-memory Upstash), `device-label.test.ts`.
- Manual on TEST: one-click change then Preview at once; switch tab within a second, come back, edit; Publish then one change; two browsers, Take over and Take back; the first browser offline.

No migration, no package release.
