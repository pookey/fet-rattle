// Writes the guide's edition for FET, docs/guide/fet-questions.html, from src/help/questions.md. test/guide.test.ts fails when it is out of date.
//   npm run guide:fet
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fetEdition, readGuide } from "../src/help/guide.js";

const app = path.resolve(import.meta.dirname, "..");
const to = path.join(app, "../docs/guide/fet-questions.html");
mkdirSync(path.dirname(to), { recursive: true });
writeFileSync(to, fetEdition(readGuide(readFileSync(path.join(app, "src/help/questions.md"), "utf8"))));
console.log(`Wrote ${path.relative(process.cwd(), to)}`);
