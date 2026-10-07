# Development plan

Assessed against [getpaseo/paseo](https://github.com/getpaseo/paseo) commit
`9760292650216e4cb93fa787085251029c882130` (v0.11.0-beta.4, 2026-10-05).
All `packages/...` paths below are in that repository; plugin-API behavior
follows the v0.8+ plugin contract (`paseo.sh/docs/plugins/v0.8/reference`).

Target client: the macOS desktop app (Electron, renders the `packages/app` web
bundle). The daemon and plugin subprocess run on the daemon machine.

## Focus: Slack-style scheduled send

Schedule a chat message for later delivery from the composer, choosing one of
three triggers:

1. when the provider's token/session limit has lifted,
2. when all of the agent's sub-agents have completed,
3. at a custom time (picker).

### Feasibility verdict

| Piece | Verdict | Evidence |
|---|---|---|
| Arrow attached to the built-in send button | **Not possible via plugin** — no API modifies composer chrome; no send-intercept hook (`server.before` covers only `agent.create`, `agent.session_open`, `workspace.create`) | `packages/plugin/src/client/contracts.ts:133-154` (full client surface) |
| Reading the typed composer draft | **Not possible** — drafts are app-owned (`packages/app/src/stores/draft-store/`); message text must be typed in plugin UI or passed as `/schedule` args | |
| Schedule UI in the composer | **Feasible** — `addComposerPill` per agent; pill `behavior: { kind: "popover", Content }` opens plugin UI next to Tasks/Subagents | `packages/plugin/src/client/buttons.ts:14-18,55-57` |
| `/schedule <message>` command | **Feasible** — client slash command receives raw args, calls plugin RPC | reference → Client slash commands |
| Server-side scheduler + delivery | **Feasible** — `server.handle` RPCs + `paseo.agents.ref(id).send(text)` | `packages/client/src/index.ts:364` |
| Persistence across daemon restarts | **Feasible** — `server.registerSettings` (host-scoped, versioned, Zod) | `packages/plugin/src/server/contracts.ts:25-33` |

### Trigger mechanisms

**Token/session limit lifted.** `paseo.providers.listUsage()` (on `PaseoApi`,
requires host feature `providerUsageList`, ≥0.1.98) returns per-provider
windows with `usedPct`, `tone: "warning" | "danger"`, `resetsAt`, `runsOutAt`
(`packages/protocol/src/messages.ts:6201-6246`). Poll; deliver when the
provider's flagged set clears (and not before the earliest known `resetsAt`).
If usage reporting is unavailable for the provider, keep waiting and surface
"usage unknown" in the panel.

**All sub-agents completed.** Agent snapshots carry no `parentAgentId`
(`messages.ts:811-842`), so children are detected from the parent's timeline:
`paseo.agents.ref(id).timeline.refetch({ direction: "tail" })` → `tool_call`
items with `detail.type === "sub_agent"` and `status: "running"`
(`agent-types.ts:285-296`). Deliver when no sub-agent tool call is running and
the parent agent `status` is not `"running"` (`agent-lifecycle.ts:1-6`). Poll
every ~30s; also re-check on `agent.turn_ended` hooks.

**Custom time.** Client computes the target instant; server arms a timer with
drift re-check. Delivery additionally waits for agent idle (avoids steering a
live turn) with a bypass timeout.

### UX design

- Composer pill "Schedule" (Lucide `CalendarClock`), per agent, opening a
  popover: multiline message `TextInput`, trigger chooser, quick chips
  (+1h/+2h/tomorrow 09:00) plus `HH:MM` input for custom time.
- `/schedule <time> <message>` slash command; time accepts `90m`/`2h`
  (relative) or `HH:MM` (absolute today-or-tomorrow).
- Agent-scoped panel "Scheduled messages" listing pending/delivered/failed
  entries with cancel; ⌘K Command Center item opens it.
- Scheduled rows live in the plugin settings store; a status line in the panel
  explains each trigger's current wait state.

### Out of scope (would need upstream changes)

- Modifying the built-in send button or capturing the composer draft
  (app-core composer changes in `packages/app`).

## Repository layout

```
paseo-plus-plus/
  flake.nix            # NixOS devshell (nodejs_22, tsls)
  docs/                # this plan
  plugin/              # Paseo plugin, id: plusplus
    paseo-plugin.json
    index.client.tsx   # pill, slash command, panel, command center item
    index.server.ts    # RPC handlers + scheduler wiring
    client/ server/ shared/
```

## Milestones

| M | Scope | Exit criteria |
|---|-------|---------------|
| 0 | Scaffold via `paseo plugin init`, manifest id `plusplus`, typecheck green | `npm run typecheck` passes |
| 1 | Shared contracts + server scheduler core with `custom_time`, persistence, delivery | `/schedule 1m ping` delivers; queue survives `paseo plugin reload` |
| 2 | `limit_lifted` trigger via `providers.listUsage()` polling | Schedules fire when a flagged window clears |
| 3 | `subagents_done` trigger via timeline scan + turn hooks | Fires when children finish and parent idles |
| 4 | Composer pill popover + agent panel + Command Center item | Full UX on macOS app, light/dark + compact audit |
| 5 | Install on the local daemon, end-to-end verification | `paseo plugin ls` → `running`; live checks |

## Risks

- `providers.listUsage` needs host ≥0.1.98 and per-provider usage support;
  otherwise `limit_lifted` degrades to "waiting, usage unknown".
- Timeline `sub_agent` detection depends on providers emitting sub-agent tool
  calls (Claude Code/Codex do); ACP providers may not.
- `send()` while a turn is active steers the running turn; delivery waits for
  idle with a 10-minute bypass.
- Plugin subprocess stop (reload/disable/daemon shutdown) clears in-memory
  timers; pending schedules re-arm from settings on next start. Missed
  `custom_time` deadlines deliver on re-arm.

## Verification (every milestone)

1. `npm run typecheck` in `plugin/`.
2. `paseo plugin install ./plugin` / `paseo plugin reload plusplus`;
   `paseo plugin ls` shows `running`; `paseo plugin logs plusplus` clean.
3. macOS app: pill in composer track, popover works with keyboard, ⌘K item,
   panel renders in light/dark, compact layout checked.
4. `rg -n "document\.|window\.|localStorage|navigator\.|<[a-z]+[ >]|className=|onClick=" plugin/client/`
   must be clean.

---

## Parked research (previous scope)

Earlier feasibility work on three UI features, kept for reference:

1. **PR number on the session-header GitHub button** — built-in button
   `WorkspaceOpenInEditorButton` already fetches PR status and discards
   `status.number` (`packages/app/src/workspace/open-in-editor/button.tsx:116-119`,
   `messages.ts:5298`); upstream fix ~10 lines. Plugin alternative:
   `addHeaderButton` adjacent button resolved via server-side `gh`/GitHub API
   (no `checkoutPrStatus` on `PaseoApi`).
2. **Linear parity** — no built-in Linear support; `plugin-examples/linear` is
   an attachment source only. Feasible: attachment source + timeline
   transformer/renderer chips on `user_message` (transformer *replaces* rows —
   `app/src/plugins/timeline/model.ts:53`; projected items carry text only)
   + Command Center action + composer pill. Composer auto-attach of pasted
   URLs is not plugin-extensible (forge registry is app-core).
3. **Chat-outline hover preview** — rail already shows a 120-char preview;
   `timestamp` is in the payload and unused
   (`packages/app/src/agent-stream/chat-outline/rail.web.tsx:176-182`). No
   plugin API touches the rail; upstream fix is small.
