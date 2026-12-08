import { randomUUID } from "node:crypto";
import type { PaseoApi } from "@getpaseo/client";
import type { RpcInput } from "@getpaseo/plugin";
import type { Schedule, ScheduleTrigger } from "../shared/schedule";
import {
  cancelScheduleRpc,
  createScheduleRpc,
  listSchedulesRpc,
} from "../shared/schedule";
import { ScheduleStore } from "./store";
import {
  evaluateLimitLifted,
  evaluateSubagentsDone,
  pollIntervalMs,
} from "./triggers";

const MAX_TIMEOUT_MS = 2_147_483_000;
const IDLE_POLL_MS = 10_000;
const IDLE_WAIT_LIMIT_MS = 10 * 60_000;

interface ManagedSchedule {
  schedule: Schedule;
  controller: AbortController;
}

export class Scheduler {
  private readonly store = new ScheduleStore();
  private readonly managed = new Map<string, ManagedSchedule>();
  private paseo: PaseoApi | null = null;
  private armed = false;

  async start(): Promise<void> {
    const stored = await this.store.load();
    for (const schedule of stored) {
      this.managed.set(schedule.id, {
        schedule,
        controller: new AbortController(),
      });
    }
  }

  notePaseo(paseo: PaseoApi): void {
    this.paseo = paseo;
    if (this.armed) return;
    this.armed = true;
    for (const entry of this.managed.values()) {
      if (entry.schedule.status !== "pending") continue;
      void this.run(entry);
    }
  }

  async stop(): Promise<void> {
    for (const entry of this.managed.values()) {
      entry.controller.abort();
    }
    await this.store.flush(this.all());
  }

  async create(input: RpcInput<typeof createScheduleRpc>): Promise<{ schedule: Schedule }> {
    const schedule: Schedule = {
      id: randomUUID(),
      agentId: input.agentId,
      workspaceId: input.workspaceId,
      text: input.text,
      trigger: normalizeTrigger(input.trigger),
      status: "pending",
      createdAt: new Date().toISOString(),
      deliveredAt: null,
      lastError: null,
      note: null,
    };
    const entry: ManagedSchedule = {
      schedule,
      controller: new AbortController(),
    };
    this.managed.set(schedule.id, entry);
    this.persist();
    if (this.armed) void this.run(entry);
    return { schedule };
  }

  async list(input: RpcInput<typeof listSchedulesRpc>): Promise<{ schedules: Schedule[] }> {
    return {
      schedules: this.all()
        .filter((schedule) => schedule.agentId === input.agentId)
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    };
  }

  async cancel(input: RpcInput<typeof cancelScheduleRpc>): Promise<{ schedule: Schedule }> {
    const entry = this.managed.get(input.id);
    if (!entry) throw new Error("Schedule not found");
    if (entry.schedule.status !== "pending") {
      throw new Error(`Cannot cancel a schedule with status "${entry.schedule.status}"`);
    }
    entry.controller.abort();
    entry.schedule = {
      ...entry.schedule,
      status: "cancelled",
      note: null,
    };
    this.managed.set(entry.schedule.id, entry);
    this.persist();
    return { schedule: entry.schedule };
  }

  private all(): Schedule[] {
    return [...this.managed.values()].map((entry) => entry.schedule);
  }

  private persist(): void {
    this.store.save(this.all());
  }

  private requirePaseo(): PaseoApi {
    if (!this.paseo) throw new Error("Paseo API not available yet");
    return this.paseo;
  }

  private async run(entry: ManagedSchedule): Promise<void> {
    const { signal } = entry.controller;
    try {
      await this.waitForTrigger(entry, signal);
      if (signal.aborted) return;
      await this.waitForIdle(entry, signal);
      if (signal.aborted) return;
      await this.requirePaseo().agents.ref(entry.schedule.agentId).send(entry.schedule.text);
      entry.schedule = {
        ...entry.schedule,
        status: "delivered",
        deliveredAt: new Date().toISOString(),
        note: null,
        lastError: null,
      };
    } catch (error) {
      if (signal.aborted) return;
      entry.schedule = {
        ...entry.schedule,
        status: "failed",
        lastError: errorMessage(error),
        note: null,
      };
    }
    this.managed.set(entry.schedule.id, entry);
    this.persist();
  }

  private async waitForTrigger(entry: ManagedSchedule, signal: AbortSignal): Promise<void> {
    const { trigger } = entry.schedule;
    if (trigger.kind === "custom_time") {
      await sleepUntil(new Date(trigger.at), signal);
      return;
    }
    const interval = pollIntervalMs(trigger.kind);
    while (!signal.aborted) {
      const verdict =
        trigger.kind === "limit_lifted"
          ? await evaluateLimitLifted(this.requirePaseo(), await this.agentProvider(entry))
          : await evaluateSubagentsDone(this.requirePaseo(), entry.schedule.agentId);
      if (signal.aborted) return;
      this.updateNote(entry, verdict.note);
      if (verdict.ready) return;
      await sleep(interval, signal);
    }
  }

  private async waitForIdle(entry: ManagedSchedule, signal: AbortSignal): Promise<void> {
    const deadline = Date.now() + IDLE_WAIT_LIMIT_MS;
    while (!signal.aborted && Date.now() < deadline) {
      const result = await this.requirePaseo().agents.ref(entry.schedule.agentId).refresh();
      if (!result || (result.agent.status !== "running" && result.agent.status !== "initializing")) return;
      this.updateNote(entry, "trigger met; waiting for the agent to idle");
      await sleep(IDLE_POLL_MS, signal);
    }
  }

  private async agentProvider(entry: ManagedSchedule): Promise<string> {
    const result = await this.requirePaseo().agents.ref(entry.schedule.agentId).refresh();
    return result?.agent.provider ?? "";
  }

  private updateNote(entry: ManagedSchedule, note: string): void {
    if (entry.schedule.note === note) return;
    entry.schedule = { ...entry.schedule, note };
    this.managed.set(entry.schedule.id, entry);
    this.persist();
  }
}

function normalizeTrigger(trigger: ScheduleTrigger): ScheduleTrigger {
  if (trigger.kind === "custom_time") {
    const at = new Date(trigger.at);
    if (Number.isNaN(at.getTime())) throw new Error("Invalid schedule time");
    return { kind: "custom_time", at: at.toISOString() };
  }
  return trigger;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function sleepUntil(target: Date, signal: AbortSignal): Promise<void> {
  return (async () => {
    while (!signal.aborted) {
      const remaining = target.getTime() - Date.now();
      if (remaining <= 0) return;
      await sleep(Math.min(remaining, MAX_TIMEOUT_MS), signal);
    }
  })();
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
