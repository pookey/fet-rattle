// The API server: the JSON API and the app's own pages. Part of the FET web app (AGPL-3.0).
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { openDb } from "../db/client.js";
import { makeApp } from "./app.js";
import { config } from "./config.js";
import { makeData } from "./data.js";
import { scheduleBackups } from "../db/backup.js";

const db = openDb(config.db, config.migrations);
const app = makeApp(makeData(db));

if (existsSync(config.webRoot)) {
  const index = readFileSync(path.join(config.webRoot, "index.html"), "utf8");
  app.use("/assets/*", serveStatic({ root: config.webRoot }));
  app.use("/favicon.svg", serveStatic({ root: config.webRoot }));
  app.use("/theme.js", serveStatic({ root: config.webRoot }));
  // Every other page is the app's: it reads the address itself.
  app.get("*", (c) => c.html(index));
}

if (config.backupHours > 0 && config.db !== ":memory:") scheduleBackups(config.db, config.backupDir, config.backupKeep, config.backupHours);

serve({ fetch: app.fetch, port: config.port, hostname: "0.0.0.0" }, (info) => {
  console.log(`FET web app on http://localhost:${info.port}${config.devSignIn ? " (development sign-in is on)" : ""}`);
});
