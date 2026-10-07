import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const ScheduleTriggerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("custom_time"), at: z.string() }),
  z.object({ kind: z.literal("limit_lifted") }),
  z.object({ kind: z.literal("subagents_done") }),
]);

export type ScheduleTrigger = z.infer<typeof ScheduleTriggerSchema>;

export const ScheduleStatusSchema = z.enum([
  "pending",
  "delivered",
  "failed",
  "cancelled",
]);

export type ScheduleStatus = z.infer<typeof ScheduleStatusSchema>;

export const ScheduleSchema = z.object({
  id: z.string(),
  agentId: z.string(),
  workspaceId: z.string(),
  text: z.string(),
  trigger: ScheduleTriggerSchema,
  status: ScheduleStatusSchema,
  createdAt: z.string(),
  deliveredAt: z.string().nullable(),
  lastError: z.string().nullable(),
  note: z.string().nullable(),
});

export type Schedule = z.infer<typeof ScheduleSchema>;

export const createScheduleRpc = defineRpc({
  name: "plusplus.schedule.create",
  input: z.object({
    agentId: z.string(),
    workspaceId: z.string(),
    text: z.string().min(1),
    trigger: ScheduleTriggerSchema,
  }),
  output: z.object({ schedule: ScheduleSchema }),
});

export const listSchedulesRpc = defineRpc({
  name: "plusplus.schedule.list",
  input: z.object({ agentId: z.string() }),
  output: z.object({ schedules: z.array(ScheduleSchema) }),
});

export const cancelScheduleRpc = defineRpc({
  name: "plusplus.schedule.cancel",
  input: z.object({ id: z.string() }),
  output: z.object({ schedule: ScheduleSchema }),
});

export function describeTrigger(trigger: ScheduleTrigger): string {
  switch (trigger.kind) {
    case "custom_time":
      return `Custom time (${trigger.at})`;
    case "limit_lifted":
      return "When token limit lifts";
    case "subagents_done":
      return "When sub-agents finish";
  }
}
