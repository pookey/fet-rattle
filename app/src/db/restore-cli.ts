// Restores the database from a backup. With the app stopped:
//   docker compose stop api worker
//   docker compose run --rm --no-deps api node dist/db/restore-cli.js            (lists the backups)
//   docker compose run --rm --no-deps api node dist/db/restore-cli.js fet-YYYYMMDD-HHMMSS.db
//   docker compose up -d
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import path from "node:path";
import { config } from "../server/config.js";
import { listBackups, restore } from "./backup.js";

const name = process.argv[2];
if (!name) {
  const all = listBackups(config.backupDir);
  if (!all.length) console.log(`No backups in ${config.backupDir}.`);
  for (const b of all) console.log(`${path.basename(b.file)}  ${b.at.toISOString().slice(0, 16).replace("T", " ")} UTC  ${Math.round(b.bytes / 1024)} KB`);
  process.exit(0);
}
const file = path.isAbsolute(name) ? name : path.join(config.backupDir, path.basename(name));
try {
  const kept = restore(file, config.db);
  console.log(`Restored ${path.basename(file)} to ${config.db}.${kept ? ` The database it replaced is kept as ${kept}.` : ""}`);
} catch (e) {
  console.error(`Not restored: ${(e as Error).message}`);
  process.exit(1);
}
