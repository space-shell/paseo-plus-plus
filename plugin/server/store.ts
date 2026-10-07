import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { Schedule } from "../shared/schedule";

const FILE_VERSION = 1;

interface StoreDocument {
  version: number;
  schedules: Schedule[];
}

function storePath(): string {
  const home = process.env.PASEO_HOME ?? path.join(homedir(), ".paseo");
  return path.join(home, "plugin-data", "plusplus", "schedules.json");
}

export class ScheduleStore {
  private writeTimer: NodeJS.Timeout | null = null;
  private writing: Promise<void> = Promise.resolve();

  async load(): Promise<Schedule[]> {
    try {
      const raw = await readFile(storePath(), "utf8");
      const parsed = JSON.parse(raw) as StoreDocument;
      if (parsed.version !== FILE_VERSION || !Array.isArray(parsed.schedules)) {
        return [];
      }
      return parsed.schedules;
    } catch {
      return [];
    }
  }

  save(schedules: Schedule[]): void {
    if (this.writeTimer) clearTimeout(this.writeTimer);
    this.writeTimer = setTimeout(() => {
      this.writing = flush(schedules);
    }, 250);
  }

  async flush(schedules: Schedule[]): Promise<void> {
    if (this.writeTimer) {
      clearTimeout(this.writeTimer);
      this.writeTimer = null;
    }
    await this.writing;
    await flush(schedules);
  }
}

async function flush(schedules: Schedule[]): Promise<void> {
  const target = storePath();
  const temp = `${target}.tmp`;
  const document: StoreDocument = { version: FILE_VERSION, schedules };
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(temp, `${JSON.stringify(document, null, 2)}\n`, "utf8");
  await rename(temp, target);
}
