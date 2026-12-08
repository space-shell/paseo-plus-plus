import type { PaseoApi } from "@getpaseo/client";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { Scheduler } from "./server/scheduler";
import {
  cancelScheduleRpc,
  createScheduleRpc,
  listSchedulesRpc,
} from "./shared/schedule";

export default function contribute(server: PluginServerContext) {
  const scheduler = new Scheduler();
  void scheduler.start();

  const notePaseo = (paseo: PaseoApi) => scheduler.notePaseo(paseo);

  server.handle(createScheduleRpc, (input, { paseo }) => {
    notePaseo(paseo);
    return scheduler.create(input);
  });
  server.handle(listSchedulesRpc, (input, { paseo }) => {
    notePaseo(paseo);
    return scheduler.list(input);
  });
  server.handle(cancelScheduleRpc, (input, { paseo }) => {
    notePaseo(paseo);
    return scheduler.cancel(input);
  });

  const removeTurnHook = server.addHook("agent.turn.after", async (_event, { paseo }) => {
    notePaseo(paseo);
  });
  const removeCreatedHook = server.addHook("agent.create.after", async (_event, { paseo }) => {
    notePaseo(paseo);
  });

  return () => {
    removeTurnHook();
    removeCreatedHook();
    void scheduler.stop();
  };
}
