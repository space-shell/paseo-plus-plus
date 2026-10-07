import type { PluginClientContext } from "@getpaseo/plugin/client";
import { SchedulePopover } from "./client/schedule-popover";
import { ScheduledMessagesPanel } from "./client/panel";
import { formatRelative, parseScheduleArgs } from "./client/time";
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
    onSelect({ openPanel }) {
      openPanel("scheduled-messages");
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

  const pills = new Map<string, () => void>();
  const unsubscribe = client.paseo.agents.subscribe((update) => {
    if (update.kind !== "upsert" || !update.agent.workspaceId) return;
    const { id: agentId, workspaceId } = update.agent;
    pills.get(agentId)?.();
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
      }).remove,
    );
  });

  return () => {
    unsubscribe();
    for (const remove of pills.values()) remove();
  };
}
