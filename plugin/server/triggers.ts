import type { PaseoApi } from "@getpaseo/client";

export interface TriggerVerdict {
  ready: boolean;
  note: string;
}

const USAGE_POLL_MS = 60_000;
const SUBAGENT_POLL_MS = 30_000;

export function pollIntervalMs(kind: "limit_lifted" | "subagents_done"): number {
  return kind === "limit_lifted" ? USAGE_POLL_MS : SUBAGENT_POLL_MS;
}

export async function evaluateLimitLifted(
  paseo: PaseoApi,
  agentProvider: string,
): Promise<TriggerVerdict> {
  let payload;
  try {
    payload = await paseo.providers.listUsage();
  } catch (error) {
    return {
      ready: false,
      note: `usage reporting unavailable (${errorMessage(error)})`,
    };
  }

  const provider = payload.providers.find((entry) => entry.providerId === agentProvider);
  if (!provider) {
    return {
      ready: false,
      note: `no usage data reported for provider "${agentProvider}"`,
    };
  }

  const flagged = provider.windows.filter((window) => {
    if (window.tone === "warning" || window.tone === "danger") return true;
    return window.usedPct !== null && window.usedPct !== undefined && window.usedPct >= 95;
  });

  if (flagged.length === 0) {
    return { ready: true, note: "no usage limits flagged" };
  }

  const resets = flagged
    .map((window) => window.resetsAt)
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .sort();

  const detail =
    resets.length > 0 ? `earliest reset ${formatClock(new Date(resets[0]))}` : "no reset time reported";
  return {
    ready: false,
    note: `${flagged.length} limited usage window(s), ${detail}`,
  };
}

export async function evaluateSubagentsDone(paseo: PaseoApi, agentId: string): Promise<TriggerVerdict> {
  const result = await paseo.agents.ref(agentId).refresh();
  if (!result) {
    return { ready: true, note: "agent not found; delivery will surface any error" };
  }
  const agent = result.agent;
  if (agent.status === "running" || agent.status === "initializing") {
    return { ready: false, note: "agent is running a turn" };
  }
  if ((agent.pendingPermissions?.length ?? 0) > 0) {
    return { ready: false, note: "agent has a pending permission request" };
  }

  const page = await paseo.agents
    .ref(agentId)
    .timeline.refetch({ direction: "tail", limit: 150 });

  let running = 0;
  for (const entry of page.entries) {
    const item = entry.item;
    if (item.type === "tool_call" && item.detail.type === "sub_agent" && item.status === "running") {
      running += 1;
    }
  }

  if (running > 0) {
    return { ready: false, note: `${running} sub-agent task(s) still running` };
  }
  return { ready: true, note: "sub-agents finished" };
}

function formatClock(value: Date): string {
  const hh = String(value.getHours()).padStart(2, "0");
  const mm = String(value.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
