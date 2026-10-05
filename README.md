# paseo-plus-plus

A Paseo plugin (plus upstream contributions where the plugin API cannot reach)
improving the Paseo client UI:

1. PR number on the session-header GitHub button
2. Linear ticket parity with GitHub issue/PR handling (links, quick actions)
3. Message time in the chat-outline hover preview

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
paseo plugin reload ui-plus
paseo plugin logs ui-plus
```
