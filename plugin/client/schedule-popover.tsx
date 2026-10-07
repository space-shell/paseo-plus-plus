import type { PluginButtonContentProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/react-native";
import { useMemo, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { ScheduleTrigger } from "../shared/schedule";
import { createScheduleRpc } from "../shared/schedule";
import { formatClock, formatRelative, parseTimeSpec, tomorrowAt } from "./time";

type TriggerKind = ScheduleTrigger["kind"];

export function SchedulePopover(props: PluginButtonContentProps) {
  const { theme, layout, close } = props;
  const agentId = props.context === "agent" ? props.agentId : "";
  const workspaceId = props.workspaceId;
  const createSchedule = useRpc(createScheduleRpc);
  const toast = useToast();

  const [text, setText] = useState("");
  const [kind, setKind] = useState<TriggerKind>("custom_time");
  const [timeInput, setTimeInput] = useState("");
  const [quickAt, setQuickAt] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);

  const styles = useMemo(
    () => stylesFor(theme, layout.compact),
    [theme, layout.compact],
  );

  const customTarget = quickAt ?? (timeInput.trim().length > 0 ? parseTimeSpec(timeInput.trim()) : null);
  const canSubmit =
    text.trim().length > 0 &&
    agentId.length > 0 &&
    !busy &&
    (kind !== "custom_time" || customTarget !== null);

  async function submit() {
    if (!canSubmit) return;
    let trigger: ScheduleTrigger;
    if (kind === "custom_time") {
      if (!customTarget) return;
      trigger = { kind: "custom_time", at: customTarget.toISOString() };
    } else {
      trigger = { kind };
    }
    setBusy(true);
    try {
      await createSchedule({ agentId, workspaceId, text: text.trim(), trigger });
      toast.show("Message scheduled");
      close();
    } catch (error) {
      toast.error(errorMessage(error));
      setBusy(false);
    }
  }

  return (
    <View style={styles.popover}>
      <Text style={styles.heading}>Schedule message</Text>
      <TextInput
        style={styles.messageInput}
        value={text}
        onChangeText={setText}
        placeholder="Message to send later"
        placeholderTextColor={theme.colors.foregroundMuted}
        multiline
        autoFocus={!layout.compact}
      />
      <View style={styles.options}>
        <TriggerOption
          label="When token limit lifts"
          detail="provider usage windows clear"
          selected={kind === "limit_lifted"}
          onPress={() => setKind("limit_lifted")}
          styles={styles}
          theme={theme}
        />
        <TriggerOption
          label="When sub-agents finish"
          detail="no running sub-agent tasks, agent idle"
          selected={kind === "subagents_done"}
          onPress={() => setKind("subagents_done")}
          styles={styles}
          theme={theme}
        />
        <TriggerOption
          label="Custom time"
          detail={customTarget ? `${formatClock(customTarget)} (${formatRelative(customTarget)})` : "pick a time below"}
          selected={kind === "custom_time"}
          onPress={() => setKind("custom_time")}
          styles={styles}
          theme={theme}
        />
      </View>
      {kind === "custom_time" ? (
        <View style={styles.timeRow}>
          <QuickChip label="+1h" onPress={() => { setQuickAt(new Date(Date.now() + 3_600_000)); setTimeInput(""); }} styles={styles} theme={theme} />
          <QuickChip label="+2h" onPress={() => { setQuickAt(new Date(Date.now() + 7_200_000)); setTimeInput(""); }} styles={styles} theme={theme} />
          <QuickChip label="Tomorrow 09:00" onPress={() => { setQuickAt(tomorrowAt(9, 0)); setTimeInput(""); }} styles={styles} theme={theme} />
          <TextInput
            style={styles.timeInput}
            value={timeInput}
            onChangeText={(value) => {
              setTimeInput(value);
              setQuickAt(null);
            }}
            placeholder="HH:MM"
            placeholderTextColor={theme.colors.foregroundMuted}
          />
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Schedule message"
        disabled={!canSubmit}
        onPress={submit}
        style={[styles.submit, !canSubmit && styles.submitDisabled]}
      >
        <Text style={styles.submitText}>{busy ? "Scheduling…" : "Schedule"}</Text>
      </Pressable>
    </View>
  );
}

interface RowStyles {
  option: object;
  optionSelected: object;
  optionLabel: object;
  optionDetail: object;
  radio: object;
  radioSelected: object;
}

function TriggerOption({
  label,
  detail,
  selected,
  onPress,
  styles,
  theme,
}: {
  label: string;
  detail: string;
  selected: boolean;
  onPress: () => void;
  styles: RowStyles;
  theme: { colors: { accent: string; foreground: string; foregroundMuted: string } };
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.option, selected && styles.optionSelected]}
    >
      <View style={[styles.radio, selected && { borderColor: theme.colors.accent }]}>
        {selected ? <View style={[styles.radioSelected, { backgroundColor: theme.colors.accent }]} /> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.optionLabel}>{label}</Text>
        <Text style={styles.optionDetail}>{detail}</Text>
      </View>
    </Pressable>
  );
}

function QuickChip({
  label,
  onPress,
  styles,
  theme,
}: {
  label: string;
  onPress: () => void;
  styles: { chip: object; chipText: object };
  theme: { colors: { border: string; foreground: string } };
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.chip}>
      <Text style={styles.chipText}>{label}</Text>
    </Pressable>
  );
}

function stylesFor(
  theme: {
    colors: {
      surface0: string;
      surface1: string;
      surface2: string;
      border: string;
      foreground: string;
      foregroundMuted: string;
      accent: string;
      accentForeground: string;
    };
  },
  compact: boolean,
) {
  const pad = compact ? 10 : 14;
  return {
    popover: {
      gap: 10,
      padding: pad,
      minWidth: compact ? 260 : 320,
      backgroundColor: theme.colors.surface1,
      borderRadius: 12,
    },
    heading: { color: theme.colors.foreground, fontSize: 15, fontWeight: "600" as const },
    messageInput: {
      color: theme.colors.foreground,
      backgroundColor: theme.colors.surface0,
      borderColor: theme.colors.border,
      borderWidth: 1,
      borderRadius: 8,
      padding: 10,
      minHeight: 64,
      textAlignVertical: "top" as const,
    },
    options: { gap: 6 },
    option: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: 10,
      padding: 8,
      borderRadius: 8,
      backgroundColor: theme.colors.surface0,
      borderWidth: 1,
      borderColor: theme.colors.border,
    },
    optionSelected: { borderColor: theme.colors.accent },
    optionLabel: { color: theme.colors.foreground, fontSize: 13, fontWeight: "500" as const },
    optionDetail: { color: theme.colors.foregroundMuted, fontSize: 11 },
    radio: {
      width: 16,
      height: 16,
      borderRadius: 8,
      borderWidth: 1.5,
      borderColor: theme.colors.border,
      alignItems: "center" as const,
      justifyContent: "center" as const,
    },
    radioSelected: { width: 8, height: 8, borderRadius: 4 },
    timeRow: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: 6,
      flexWrap: "wrap" as const,
    },
    chip: {
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface0,
    },
    chipText: { color: theme.colors.foreground, fontSize: 12 },
    timeInput: {
      color: theme.colors.foreground,
      borderColor: theme.colors.border,
      borderWidth: 1,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 6,
      width: 76,
      fontSize: 13,
      backgroundColor: theme.colors.surface0,
    },
    submit: {
      paddingVertical: 10,
      borderRadius: 8,
      backgroundColor: theme.colors.accent,
      alignItems: "center" as const,
    },
    submitDisabled: { opacity: 0.5 },
    submitText: { color: theme.colors.accentForeground, fontWeight: "600" as const },
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
