import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { PluginAgentPanelProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/react-native";
import { useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import type { Schedule } from "../shared/schedule";
import { cancelScheduleRpc, describeTrigger, listSchedulesRpc } from "../shared/schedule";
import { formatDayClock, formatRelative } from "./time";

export function ScheduledMessagesPanel({ theme, layout, agentId }: PluginAgentPanelProps) {
  const listSchedules = useRpc(listSchedulesRpc);
  const cancelSchedule = useRpc(cancelScheduleRpc);
  const queryClient = useQueryClient();
  const toast = useToast();

  const query = useQuery({
    queryKey: ["plusplus", "schedules", agentId],
    queryFn: () => listSchedules({ agentId }),
    refetchInterval: 10_000,
  });

  const styles = useMemo(
    () => stylesFor(theme, layout.compact),
    [theme, layout.compact],
  );

  const schedules = query.data?.schedules ?? [];
  const pending = schedules.filter((schedule) => schedule.status === "pending");
  const history = schedules
    .filter((schedule) => schedule.status !== "pending")
    .slice(0, 15);

  async function cancel(id: string) {
    try {
      await cancelSchedule({ id });
      await queryClient.invalidateQueries({ queryKey: ["plusplus", "schedules", agentId] });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  return (
    <View style={styles.screen}>
      <Text style={styles.heading}>Scheduled messages</Text>
      {query.isLoading ? <Text style={styles.muted}>Loading…</Text> : null}
      {!query.isLoading && pending.length === 0 ? (
        <Text style={styles.muted}>
          Nothing scheduled. Use the Schedule pill in the composer or /schedule &lt;90m|2h|HH:MM&gt;
          &lt;message&gt;.
        </Text>
      ) : null}
      <View style={styles.section}>
        {pending.map((schedule) => (
          <ScheduleRow
            key={schedule.id}
            schedule={schedule}
            styles={styles}
            theme={theme}
            onCancel={() => void cancel(schedule.id)}
          />
        ))}
      </View>
      {history.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.subheading}>History</Text>
          {history.map((schedule) => (
            <ScheduleRow
              key={schedule.id}
              schedule={schedule}
              styles={styles}
              theme={theme}
              onCancel={null}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function ScheduleRow({
  schedule,
  styles,
  theme,
  onCancel,
}: {
  schedule: Schedule;
  styles: ReturnType<typeof stylesFor>;
  theme: { colors: { statusDanger: string; border: string; foregroundMuted: string } };
  onCancel: (() => void) | null;
}) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowText} numberOfLines={2}>
        {schedule.text}
      </Text>
      <Text style={styles.rowMeta}>{metaLine(schedule)}</Text>
      {schedule.status === "failed" && schedule.lastError ? (
        <Text style={styles.rowError} numberOfLines={2}>
          {schedule.lastError}
        </Text>
      ) : null}
      {onCancel ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel scheduled message" onPress={onCancel} style={styles.cancel}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function metaLine(schedule: Schedule): string {
  const parts = [describeTrigger(schedule.trigger)];
  if (schedule.trigger.kind === "custom_time") {
    const at = new Date(schedule.trigger.at);
    if (!Number.isNaN(at.getTime())) {
      parts[0] = `Custom time ${formatDayClock(at)} (${formatRelative(at)})`;
    }
  }
  if (schedule.status === "pending" && schedule.note) parts.push(schedule.note);
  if (schedule.status === "delivered" && schedule.deliveredAt) {
    parts.push(`delivered ${formatDayClock(new Date(schedule.deliveredAt))}`);
  }
  if (schedule.status === "cancelled") parts.push("cancelled");
  if (schedule.status === "failed") parts.push("failed");
  return parts.join(" · ");
}

function stylesFor(
  theme: {
    colors: {
      surface0: string;
      surface1: string;
      border: string;
      foreground: string;
      foregroundMuted: string;
      accent: string;
      accentForeground: string;
      statusDanger: string;
    };
  },
  compact: boolean,
) {
  return {
    screen: {
      flex: 1,
      padding: compact ? 16 : 24,
      gap: 12,
      backgroundColor: theme.colors.surface0,
    },
    heading: { color: theme.colors.foreground, fontSize: compact ? 18 : 22, fontWeight: "600" as const },
    subheading: { color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600" as const },
    muted: { color: theme.colors.foregroundMuted, fontSize: 13 },
    section: { gap: 8 },
    row: {
      gap: 4,
      padding: 12,
      borderRadius: 10,
      backgroundColor: theme.colors.surface1,
      borderWidth: 1,
      borderColor: theme.colors.border,
    },
    rowText: { color: theme.colors.foreground, fontSize: 13 },
    rowMeta: { color: theme.colors.foregroundMuted, fontSize: 11 },
    rowError: { color: theme.colors.statusDanger, fontSize: 11 },
    cancel: {
      alignSelf: "flex-start" as const,
      paddingVertical: 4,
      paddingHorizontal: 10,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: theme.colors.border,
      marginTop: 4,
    },
    cancelText: { color: theme.colors.foregroundMuted, fontSize: 12 },
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
