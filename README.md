# paseo-plus-plus

A Paseo plugin implementing Slack-style scheduled send: write a chat message
now and have it delivered into the same agent session later.

## Features

### Composer pill + popover

A "Schedule" pill sits next to the composer for every agent. It opens a
popover where you type the message and pick a trigger:

- **When token limit lifts** — fires once the provider usage window clears.
- **When sub-agents finish** — fires once no sub-agent tasks are running and
  the agent is idle.
- **Custom time** — quick chips (+1h, +2h, Tomorrow 09:00) or an `HH:MM` input.

### Slash command

```
/schedule <90m|2h|HH:MM> <message>
```

Schedules the message for a relative duration (`90m`, `2h`) or the next
occurrence of a wall-clock time (`HH:MM`).

### Scheduled messages panel

A per-agent workspace panel ("Scheduled messages", also reachable from the
Command Center) listing each schedule with its status (`pending`, `delivered`,
`failed`, `cancelled`), trigger, note, and error. Pending rows can be
cancelled; delivered and failed rows stay as history.

### Delivery

The plugin's server side sleeps until the trigger, then waits for the agent
to go idle (up to 10 minutes), and delivers the text into the same agent via
`agents.ref(agentId).send(text)`. Schedules persist to
`~/.paseo/plugin-data/plusplus/schedules.json`; after a daemon restart,
pending schedules are re-armed and terminal ones are kept as history.

See [docs/DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md) for the feasibility
assessment and plan.

## Development

```bash
nix develop      # node + typescript-language-server
cd plugin
npm install
npm run typecheck
```

Install into the local daemon (requires Settings -> Plugins -> Enable plugins):

```bash
paseo plugin install "$PWD/plugin"
paseo plugin reload plusplus
paseo plugin logs plusplus
```
