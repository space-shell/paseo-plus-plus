export interface ParsedScheduleArgs {
  at: Date;
  text: string;
}

const RELATIVE_PATTERN = /^(\d+)(m|h)$/;
const CLOCK_PATTERN = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export function parseScheduleArgs(args: string): ParsedScheduleArgs | null {
  const trimmed = args.trim();
  const separator = trimmed.indexOf(" ");
  if (separator <= 0) return null;
  const timeSpec = trimmed.slice(0, separator);
  const text = trimmed.slice(separator + 1).trim();
  if (text.length === 0) return null;

  const at = parseTimeSpec(timeSpec);
  if (!at) return null;
  return { at, text };
}

export function parseTimeSpec(spec: string): Date | null {
  const relative = RELATIVE_PATTERN.exec(spec);
  if (relative) {
    const value = Number(relative[1]);
    const ms = relative[2] === "h" ? value * 3_600_000 : value * 60_000;
    if (!Number.isFinite(ms) || ms <= 0) return null;
    return new Date(Date.now() + ms);
  }

  const clock = CLOCK_PATTERN.exec(spec);
  if (clock) {
    const now = new Date();
    const at = new Date(now);
    at.setHours(Number(clock[1]), Number(clock[2]), 0, 0);
    if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
    return at;
  }

  return null;
}

export function tomorrowAt(hour: number, minute: number): Date {
  const at = new Date();
  at.setDate(at.getDate() + 1);
  at.setHours(hour, minute, 0, 0);
  return at;
}

export function formatClock(value: Date): string {
  const hh = String(value.getHours()).padStart(2, "0");
  const mm = String(value.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function formatDayClock(value: Date): string {
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${month}-${day} ${formatClock(value)}`;
}

export function formatRelative(target: Date): string {
  const ms = target.getTime() - Date.now();
  if (ms <= 0) return "now";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `in ${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest > 0 ? `in ${hours}h ${rest}m` : `in ${hours}h`;
  const days = Math.round(hours / 24);
  return `in ${days}d`;
}
