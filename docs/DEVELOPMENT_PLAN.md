# Development plan

Assessed against [getpaseo/paseo](https://github.com/getpaseo/paseo) commit
`9760292650216e4cb93fa787085251029c882130` (v0.11.0-beta.4, 2026-10-05).
All `packages/...` paths below are in that repository; plugin-API behavior
follows the v0.8+ plugin contract (`paseo.sh/docs/plugins/v0.8/reference`).

Target client: the macOS desktop app. It is Electron (`packages/desktop`) and
renders the `packages/app` web bundle, so web-only components are active there.

## Feasibility summary

| # | Request | Plugin API | Upstream change | Verdict |
|---|---------|------------|-----------------|---------|
| 1 | PR number next to the GitHub icon in the session header | Cannot modify the built-in button; can add an *adjacent* header button showing `#123` | Trivial (~10 lines): data already fetched, discarded | Hybrid |
| 2 | Linear parity with GitHub detection / quick links | Mostly feasible: attachment source, timeline link chips, Command Center action, composer pill | Optional: composer auto-attach for pasted URLs is not plugin-extensible | Plugin-first |
| 3 | Hover preview on chat-outline markers shows time + content | Impossible (no rail API) | Small: content preview already exists; timestamp is in the payload, unused | Upstream only |

---

## Feature 1 — PR number on the session-header GitHub button

### What exists today

- The button is `WorkspaceOpenInEditorButton`
  (`packages/app/src/workspace/open-in-editor/button.tsx:83`), mounted icon-only
  (`hideLabels`) in the workspace screen header
  (`packages/app/src/screens/workspace/workspace-screen.tsx:3774-3781`).
- It already runs `useCheckoutPrStatusQuery`
  (`button.tsx:116-119`) but consumes only `resolvedForge` and discards
  `status`. The PR-status payload contains `number`, `url`, `title`
  (`packages/protocol/src/messages.ts:5293-5337`; `number` at 5298).
- The forge target links to the branch tree URL
  (`planner.ts:147-177`, `forge-url.ts:124-151`), not the PR.

### Plugin path (workaround)

- Plugins cannot alter built-in header chrome. `client.addHeaderButton`
  (`packages/plugin/src/client/contracts.ts:143`,
  `packages/plugin/src/client/buttons.ts:32-53`) adds a button **before** the
  built-in actions on the workspace header's right side
  (`public-docs/plugins/reference.md:1751+`), scoped to a `workspaceId`, with a
  `{ update, remove }` handle for live relabel.
- Design: per-workspace button with Lucide `GitPullRequest` icon and label
  `#123` (icon-only in compact), `onPress` → `openExternalUrl(pr.url)`.
- Data source: the SDK `PaseoApi` (`packages/client/src/index.ts:484`) has no
  `checkoutPrStatus`. The plugin's server side resolves it itself:
  `paseo.workspaces.ref(id)` → `workspaceDirectory`, then `gh pr view
  --json number,url` in that cwd, falling back to `git remote get-url origin` +
  branch + GitHub API for public repos. Cache with TTL; hide button when no PR.

### Upstream path (clean fix)

- In `button.tsx`, when the primary target `source === "forge"` and the fetched
  PR status has a `number`, render `#<number>` beside the brand icon (and/or
  switch the forge target URL to the PR when one is open for the branch).
  ~10 lines plus a test.

## Feature 2 — Linear parity with GitHub issue/PR handling

### What exists today (GitHub)

GitHub behavior the user recognizes is three mechanisms, all app-core:

1. Composer auto-attach: URLs in the draft that point at issues/PRs *of the
   workspace repo* are detected (`packages/app/src/git/forge-refs.ts:27-62`,
   grammar per forge at `forges/github.ts:90-93`) and auto-added as
   attachments (`packages/app/src/composer/forge-auto-attach.ts`).
   **Registry-driven and not extensible by plugins.**
2. Explicit "Add issue or PR" picker (`composer/index.tsx:2124-2134`) via
   `forge.search` RPC.
3. Chat linkify: any bare URL in rendered markdown is clickable
   (`markdown-parser.ts:17-18`, `assistant-file-links/link.tsx:28`) and opens
   externally — so full `linear.app` URLs in chat **already work**.

Linear has zero built-in support. `plugin-examples/linear` in the repo is an
attachment source only (picker + pill that opens the URL).

### Plugin plan (feasible)

1. **Attachment source** — port `plugin-examples/linear` (`shared/issues.ts`,
   `server/linear.ts`: GraphQL search, `LINEAR_API_KEY` env). Gives the
   composer picker and a pill that opens the ticket.
2. **Timeline link chips** — `addTimelineTransformer` querying
   `user_message` (whitelisted; `app/src/plugins/evaluate.ts:42-50`) matches
   `linear.app` URLs and `<TEAM>-<number>` identifiers in `text`;
   `addTimelineRenderer` renders the message text plus `Pressable` chips that
   call `openExternalUrl`. Constraints verified:
   - Transformed output must be `type: "plugin"` items
     (`app/src/plugins/timeline/model.ts:53`) — the transformer **replaces**
   the row; there is no keep-original-and-append. The plugin re-renders the
   message text itself (plain text for user messages; safe).
   - The projected `user_message` carries only
     `text/messageId/clientMessageId` (`app/src/plugins/timeline/projection.ts:47-53`)
     — built-in attachment pills would be lost on a replaced row. Mitigation:
     only transform messages containing Linear refs; the intersection with
     attachment-bearing messages is small, and the chip row will include the
     attached Linear snapshot text where identifiable.
   - Renderer props include `theme`, `layout`, `timestamp`, but **not**
     `navigation` (`plugin/src/client/contracts.ts:212-221`) — use
     `openExternalUrl` from `@getpaseo/plugin/client`, not the workspace
     browser.
   - Identifier→URL mapping needs the team key config (e.g. `ENG-123` →
   `https://linear.app/<org>/team/ENG-123`); settings screen via
   `defineSettings` + `addSettingsScreen`, or derive from pasted URLs.
3. **Quick action** — `addCommandCenterItem` with `context: "agent"`
   ("Open Linear ticket…") plus an `addComposerPill` per agent. The server
   tracks the latest Linear refs per agent by scanning
   `agent.turn_ended` timelines (`latestOutputText` pattern from
   `plugin-examples/lifecycle-actions`) and also supports on-demand scans via
   `paseo.agents.ref(id).timeline.refetch()`
   (`packages/client/src/index.ts:323-337` — SDK-verified). The item opens a
   popover listing detected tickets → `openExternalUrl`.
4. **Assistant messages**: `assistant_message` is transformable, but replacing
   streaming markdown rows with plugin rows risks regressions
   (`phase: "streaming"`, markdown re-render). Phase 2 decision; default off.

### Not achievable in a plugin

- Auto-attach of pasted Linear URLs in the composer draft (built-in forge
  registry only). Upstream option: generalize `forge-auto-attach` to accept
  plugin attachment sources, or add Linear to the forge/attachment registry.

## Feature 3 — Chat-outline hover preview: time + content

### What exists today

- The feature is the **chat outline** rail, web/desktop-only
  (`packages/app/src/agent-stream/chat-outline/rail.web.tsx`; native stub at
  `rail.tsx`). Active on the macOS Electron client when the panel is ≥918px
  wide and ≥2 prompts exist.
- Hover already shows a 2-line preview bubble with the first 120 chars of the
  user message (`rail.web.tsx:176-182`; preview built server-side in
  `packages/server/src/server/agent/timeline-prompt-index.ts:3-22`).
- Each prompt in the payload also carries `timestamp`
  (`packages/protocol/src/messages.ts:4647-4662`) — **unused by the rail**.

### Verdict

- No plugin API touches the rail (the full `PluginClientContext` surface is
  `packages/plugin/src/client/contracts.ts:133-154`; nothing targets the
  outline).
- Upstream fix is small: format `prompt.timestamp` and prepend it in the
  preview bubble (`rail.web.tsx:176-182`) using the app's existing date
  formatters; update `label` at `rail.web.tsx:96` and the e2e helper
  (`e2e/support/helpers/chat-outline.ts`) if needed.

---

## Repository layout

```
paseo-plus-plus/
  flake.nix            # NixOS devshell (nodejs_22, tsls)
  docs/                # this plan, upstream patch notes
  plugin/              # the Paseo plugin (paseo plugin install ./plugin)
    paseo-plugin.json  # id: ui-plus, requirements.paseo >=0.8.0
    index.client.tsx
    index.server.ts
    client/ server/ shared/
  upstream/            # notes + branches for getpaseo/paseo PRs (optional)
```

## Milestones

| M | Scope | Exit criteria |
|---|-------|---------------|
| 0 | Scaffold: `paseo plugin init`, flake devshell, typecheck green | `npm run typecheck` passes; `paseo plugin install` reaches `running` |
| 1 | Linear attachment source (port example; key via settings/env) | Picker search + attach + pill opens ticket on macOS app |
| 2 | Linear timeline chips: transformer + renderer for `user_message` | Chips render in history + live, streaming unaffected, theme/compact audit passes |
| 3 | Linear quick actions: server ref tracking + Command Center item + composer pill | ⌘K action opens latest detected ticket; popover lists all |
| 4 | PR-number header button: `addHeaderButton` + server `gh`/API resolution | Button shows `#123` for a PR branch, hides otherwise, updates on branch change |
| 5 | Upstream PRs to getpaseo/paseo: (a) PR-number label in `button.tsx`, (b) outline timestamp, (c) optional auto-attach generalization | PRs opened from a fork of `9760292` |

## Risks

- Paseo is on a 0.11 beta; pin `requirements.paseo` and re-verify APIs
  (`addHeaderButton`, transformer whitelist) on upgrades.
- `addHeaderButton` overflow: only 1 button visible compact / 3 wide
  (`app/src/plugins/buttons/view.tsx:574-576`); the PR button may land in the
  overflow menu on narrow windows.
- `gh` may be absent/unauthenticated on the daemon machine; the GitHub-API
  fallback only covers public repos.
- Replaced `user_message` rows lose built-in attachment pills (rare
  intersection; documented tradeoff).
- Plugin timeline rows appended daemon-side do not survive daemon restart
  (in-memory only) — irrelevant if we stick to transformers.

## Verification (every milestone)

1. `npm run typecheck` in `plugin/`.
2. `paseo plugin install` / `paseo plugin reload ui-plus`; `paseo plugin ls`
   shows `running`.
3. macOS app: ⌘K for Command Center, `/` for slash context, hover/compact
   checks, light+dark theme audit (`theme.colors` only).
4. `rg -n "document\.|window\.|localStorage|navigator\.|<[a-z]+[ >]|className=|onClick=" client/`
   inside `plugin/` must be clean.
5. `paseo plugin logs ui-plus` for server-side errors.
