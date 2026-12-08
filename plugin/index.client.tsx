import type { PluginButtonRegistration, PluginClientContext } from "@getpaseo/plugin/client";
import { SchedulePopover } from "./client/schedule-popover";
import { ScheduledMessagesPanel } from "./client/panel";
import { parseScheduleArgs } from "./client/time";
import { createScheduleRpc } from "./shared/schedule";

export default function contribute(client: PluginClientContext) {
  client.addWorkspacePanel({
    id: "scheduled-messages",
    title: "Scheduled messages",
    icon: "CalendarClock",
    context: "agent",
    Component: ScheduledMessagesPanel,
  });

  client.addCommandCenterItem({
    id: "view-scheduled-messages",
    title: "Scheduled messages",
    icon: "CalendarClock",
    keywords: ["schedule", "send later", "plusplus"],
    context: "agent",
    onSelect({ workspaceLayout }) {
      workspaceLayout.open({ panelId: "scheduled-messages" });
    },
  });

  client.addSlashCommand({
    name: "schedule",
    description: "Schedule this message for later delivery",
    argumentHint: "<90m|2h|HH:MM> <message>",
    context: "agent",
    async onSubmit({ args, agent, workspace, rpc }) {
      const parsed = parseScheduleArgs(args);
      if (!parsed) {
        throw new Error("Usage: /schedule <90m|2h|HH:MM> <message>");
      }
      await rpc(createScheduleRpc, {
        agentId: agent.id,
        workspaceId: agent.workspaceId ?? workspace.id,
        text: parsed.text,
        trigger: { kind: "custom_time", at: parsed.at.toISOString() },
      });
    },
  });

  const pills = new Map<string, PluginButtonRegistration>();

  function upsertPill(agentId: string, workspaceId: string): void {
    // The button is static, so an existing pill never needs updating; re-pushing
    // it on every agent update re-renders the composer track and destabilizes
    // open popovers (observed as a duplicated unanchored popover at 0,0).
    if (pills.has(agentId)) return;
    pills.set(
      agentId,
      client.addComposerPill({
        id: "schedule",
        workspaceId,
        agentId,
        button: {
          title: "Schedule message",
          icon: "CalendarClock",
          label: "Schedule",
          behavior: { kind: "popover", Content: SchedulePopover },
        },
      }),
    );
  }

  function removePill(agentId: string): void {
    pills.get(agentId)?.remove();
    pills.delete(agentId);
  }

  function syncPills(
    entries: ReadonlyArray<{ agent: { id: string; workspaceId?: string | null } }>,
  ): void {
    const seen = new Set<string>();
    for (const { agent } of entries) {
      if (!agent.workspaceId) continue;
      seen.add(agent.id);
      upsertPill(agent.id, agent.workspaceId);
    }
    for (const agentId of [...pills.keys()]) {
      if (!seen.has(agentId)) removePill(agentId);
    }
  }

  // Pills follow the agent directory through an owned list subscription. A bare
  // `paseo.agents.subscribe()` only attaches a passive local listener and never
  // requests data, so pills would never register for agents that already exist.
  let releaseSubscription: (() => void) | null = null;
  void client.paseo.agents
    .list({ filter: { includeArchived: false }, subscribe: {} })
    .then((directory) => {
      const unsubscribe = directory.subscription.subscribe({
        snapshot({ entries }) {
          syncPills(entries);
        },
        update(message) {
          if (message.type !== "agent_update") return;
          const update = message.payload;
          if (update.kind === "upsert" && update.agent.workspaceId) {
            upsertPill(update.agent.id, update.agent.workspaceId);
          } else if (update.kind === "remove") {
            removePill(update.agentId);
          }
        },
        error(error) {
          console.error("[plusplus] agent directory subscription failed:", error);
        },
      });
      releaseSubscription = () => {
        unsubscribe();
        void directory.subscription.release();
      };
    })
    .catch((error) => {
      console.error("[plusplus] could not subscribe to the agent directory:", error);
    });

  return () => {
    releaseSubscription?.();
    releaseSubscription = null;
    for (const pill of pills.values()) pill.remove();
    pills.clear();
  };
}
