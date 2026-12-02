---
name: data-revalidation
description: Use when a Quicktalog mutation needs to refresh data - deciding which cache to invalidate and how the UI updates after a create/update/delete/publish. Covers the two server-side revalidation helpers, the builder's draft table, and the client-side router.refresh / refreshDashboardData / refreshUserData split, so you avoid redundant or missing refreshes.
---

# Data Revalidation

Quicktalog has **four** independent freshness mechanisms. Calling the wrong ones gives stale UI; calling all of them gives redundant re-fetches. This skill defines who owns what. Background: [plans/archive/revalidation-analysis.md](../../plans/archive/revalidation-analysis.md).

## The core rule

**The server action owns cache invalidation. The client only triggers a re-render.**

A mutation changes data → it invalidates the caches it touched → the client re-renders. The client should not re-invalidate what the server already invalidated.

## The four mechanisms

| Mechanism | Where | Owner | When |
|---|---|---|---|
| `revalidateCatalogue(name?)` | [lib/cache/revalidate.ts](../../../src/lib/cache/revalidate.ts) | **Server action** | Any create/update/publish/delete of a catalogue |
| `revalidateDashboard()` | [lib/cache/revalidate.ts](../../../src/lib/cache/revalidate.ts) | **Server action** | Anything that changes dashboard stats (status, delete, create, duplicate) |
| `saveOwnedDraft` / `writeOwnedDraft` | **inside** the `withUser` transaction | **Server action** | Builder drafts are rows in `public.catalogue_drafts` (`src/lib/catalogue/draft-store.ts`), not a cache: the draft **is** the owner's unsaved work. Deleting a catalogue takes its draft with it through the foreign key, so there is nothing to clean up separately |
| `router.refresh()` | client component | **Client** | After awaiting the action, to re-render server components with fresh data |

Two client helpers exist on top of `router.refresh()` - use them only when their specific condition holds:

- **`refreshDashboardData()`** ([hooks/useDashboardData.ts](../../../src/hooks/useDashboardData.ts)) - SWR `mutate()` by key for the dashboard's analytics/catalogues/newsletter. It is a plain function, not a hook, so call it from anywhere a mutation changes dashboard data (the builder calls it after publishing so the dashboard is fresh on return). It fetches only while the dashboard is mounted; otherwise it marks the cache stale. Inside the dashboard, `useDashboardData(...).refreshAll` is the same function. The dashboard page loads the overview on the server (`loadDashboardOverview` in `src/lib/dashboard/overview.ts`, the same selectors the three routes use) and `useDashboardData` writes it into these SWR keys on mount, so every visit to the page starts from fresh data without the browser fetching the routes.
- **`refreshUserData()`** ([context/UserContext.tsx](../../../src/context/UserContext.tsx)) - re-fetches the user's plan/usage. Use **only when the mutation changed the user's usage or limits** (creating/deleting a catalogue, hitting a plan gate). Not for edits within an existing catalogue.

## Which server helper to call

`revalidateCatalogue(name)` revalidates the `/catalogues` listing + the specific catalogue page and its tags. `revalidateDashboard()` revalidates `/dashboard` and the root layout.

| Operation | Server-side calls |
|---|---|
| create catalogue | `revalidateCatalogue(slug)` + `revalidateDashboard()` |
| update catalogue (content edit) | `revalidateCatalogue(name)` |
| publish catalogue | `revalidateCatalogue(name)` + `revalidateDashboard()` |
| update status | `revalidateCatalogue(name)` + `revalidateDashboard()` |
| duplicate | `revalidateCatalogue(newSlug)` + `revalidateDashboard()` |
| delete one | `revalidateCatalogue(name)` + `revalidateDashboard()` |
| delete many | `revalidateCatalogue()` (no name → listing only) + `revalidateDashboard()` |

Rule of thumb: pass the **name** whenever a single catalogue changed; add **`revalidateDashboard()`** whenever the change affects counts/stats shown on the dashboard. This matches [actions/catalogue.ts](../../../src/actions/catalogue.ts).

## Client side: the minimal pattern

```typescript
// In a dashboard component, after a mutation that changes plan usage:
await deleteItem(name);   // server action already invalidated Next.js; the draft went with the row
await refreshDashboardData(); // SWR: dashboard caches
await refreshUserData();  // usage/limit changed (create/delete only)
router.refresh();         // re-render server components
```

Off the dashboard, or for an edit that doesn't touch usage, you need **only** `router.refresh()`. Don't reflexively paste all four - each extra call is a redundant network round-trip.

## Two data layers (know this)

Server actions write via **Drizzle**; `src/app/api/items/route.ts` writes the same `catalogues` table via **Supabase**. Both call revalidation, so a write can happen on two paths. Prefer the server-action (Drizzle) path for app mutations; don't introduce a second path for data an action already owns. See [[server-action-and-route]].

## Common Mistakes

- **Client re-invalidates what the server already did** - e.g. calling a `revalidateData()`-style purge from the component after the action already revalidated. Redundant; the action owns it.
- **Mounting `useDashboardData` just to refresh** - it subscribes and fetches all three endpoints. Call `refreshDashboardData()` instead.
- **`refreshUserData()` on a content edit** - usage didn't change, so it's a wasted re-fetch. Reserve it for create/delete/plan-gate operations.
- **Forgot the draft write in the action** - the builder reads the draft on top of the database row (`readOwnedDraft`), so an action that publishes or restores without writing the draft leaves the editor showing the old one. Publish writes it with `publish: true`, which is also what clears "Unpublished changes". Any server write of the draft also moves its timestamp, so it must return `draftUpdatedAt` and the open builder must adopt it (`status.adoptSaved` / `status.markPublished(ts)`); otherwise the builder's next autosave is refused as "Changed somewhere else".
- **Nuclear revalidation** - purging the root layout for a single-catalogue edit. Pass the `name` and target it instead.
- **Missing `revalidateDashboard()`** - a status change or delete that doesn't refresh dashboard stats.
- **`router.refresh()` after a sign-in/sign-out navigation** - `SupabaseAuthProvider` already refreshes when the user changes. A second refresh queued behind `router.push/replace` never settles in Next 15's router, so the page hangs (spinner forever). After changing the session, only navigate (see [SignInForm.tsx](../../../src/components/auth/forms/SignInForm.tsx)).
