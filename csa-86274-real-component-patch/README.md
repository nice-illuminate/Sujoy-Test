# CSA-86274 — real-component patch

This is a **code patch against the actual `csa-agentic-analytics-ao-webapp` repo**, not a mockup. It implements the "Open published AI agent" project-access check using the real `Button` / `Tooltip` / `DropdownMenu` components from `@nice/cognigy-ui-component-library` — the same components `ViewAgentHeader` and `PublishedVersionsChip` already use today.

## What's here

- `CSA-86274-project-access-check.patch` — a unified diff. Apply with:
  ```
  git apply CSA-86274-project-access-check.patch
  ```
  (run from the repo root; add `--check` first to dry-run against your current tree)
- `full-files/` — the complete post-patch content of each touched file, in case the repo has drifted since this was written and the patch doesn't apply cleanly. Diff these against your local copies instead.

## Files touched

| File | Change |
|---|---|
| `src/lib/registry/components/view-ai-agent-utils.ts` | Adds `hasProjectAccess(projectId, myProjects)` — the AC-1 access-determination logic (match by `projectId`, not name). |
| `src/lib/registry/components/view-ai-agent-published-versions.tsx` | `PublishedVersionsChip` now takes `myProjects` and `membershipCheckFailed` props and gates the single-link / dropdown-row states per CSA-86274 AC-2 through AC-8. |
| `src/lib/registry/components/view-ai-agent-header.tsx` | Threads `myProjects` / `membershipCheckFailed` down to `PublishedVersionsChip`. |
| `src/lib/registry/components/view-ai-agent.tsx` | Passes the **already-fetched** `projects` state (from `fetchCognigyProjects()`, used today for the Project Name dropdown) as `myProjects` — no new fetch. Adds `projectsFetchFailed` state, set when that fetch's `.catch()` fires, to drive the fail-open path. |

## Important — this is unverified

I (Claude) have **read-only** access to the real repo and **no credentials** to the private npm registry that resolves `@nice/cognigy-ui-component-library`. That means:

- I could not run `npm install` or `npm run dev` against the real app.
- I could not visually confirm this renders correctly or passes `tsc` / `eslint` / the component tests.
- The logic and prop wiring are correct **as read from the actual source files** (verified against the real `PublishedMetadata`, `CognigyProject`, and component APIs), and pass a basic bracket/JSX-balance sanity check — but that is not the same as a real build.

**Before merging:** apply the patch, run `npm run validate` (lint + typecheck + tests), and eyeball it in the browser. Please treat this as a strong starting draft, not a finished PR.

## What's intentionally NOT in this patch

- CSA-88385 (the dependent "advanced" story — naming the specific project in the tooltip). The generic message in this patch is CSA-86274's scope. The upgrade is a small, flagged change: `PublishedMetadata.projectName` is already available on every version, so CSA-88385 is just swapping `NO_ACCESS_TOOLTIP`'s constant string for a function that interpolates `v.projectName` — see the comment above that constant in `view-ai-agent-published-versions.tsx`.
- Any change to the Publish flow, the Status field, or per-version URL-availability logic (`hasUrl`) — all unchanged from today.
