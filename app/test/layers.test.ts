// The wall between organisations rests on one data layer (docs/design/webapp.md, "Security and personal data"):
// no request handler may reach the database except through src/server/data.ts.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const SERVER = path.resolve(import.meta.dirname, "../src/server");

it("only data.ts in src/server imports the ORM or the tables", () => {
  const offenders = readdirSync(SERVER)
    .filter((f) => f.endsWith(".ts") && f !== "data.ts" && f !== "main.ts")
    .filter((f) => /from\s+["'](drizzle-orm[^"']*|better-sqlite3|\.\.\/db\/schema\.js)["']/.test(readFileSync(path.join(SERVER, f), "utf8")));
  expect(offenders).toEqual([]);
});
