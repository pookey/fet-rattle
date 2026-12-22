// Writes src/engine/fetlang.json from FET 7.14.1's translations (upstream/fet-7.14.1/translations/fet_*.ts): for each language
// fet-cl takes (src/cl/fetcl.cpp, initLanguagesSet), the translation of each sentence of FET's that the app reads back from the
// files fet-cl writes (src/worker/main.ts, readResult), so that it can read them in any language. A sentence a language leaves
// empty is left out: Qt then writes the English one (QCoreApplication::translate). Unfinished ones that have text are kept,
// since lrelease builds them in by default; the reader takes the English sentence as well, so either way it reads the file.
//   npx tsx scripts/fetlang-table.ts [--check]
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { FET_SENTENCES, sentenceKey } from "../src/engine/fetlang.js";
import { parseXml, type XmlElement } from "../src/translator/xml.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const FET = path.join(ROOT, "upstream/fet-7.14.1");
const OUT = path.join(ROOT, "app/src/engine/fetlang.json");

const child = (e: XmlElement, name: string) => e.items.find((i): i is XmlElement => typeof i !== "string" && i.name === name);
const children = (e: XmlElement, name: string) => e.items.filter((i): i is XmlElement => typeof i !== "string" && i.name === name);
const text = (e: XmlElement | undefined) => (e ? e.items.filter((i): i is string => typeof i === "string").join("") : "");

// The languages fet-cl accepts, in its order (src/cl/fetcl.cpp, initLanguagesSet).
const cl = readFileSync(path.join(FET, "src/cl/fetcl.cpp"), "utf8");
const init = cl.slice(cl.indexOf("void initLanguagesSet()"), cl.indexOf("void setLanguage("));
const languages = [...init.matchAll(/languagesSet\.insert\("([A-Za-z_]+)"\)/g)].map((m) => m[1]);

const wanted = new Set(FET_SENTENCES.map(sentenceKey));
const table: Record<string, Record<string, string>> = {};
for (const lang of languages) {
  if (lang === "en_US") continue;
  const ts = readFileSync(path.join(FET, `translations/fet_${lang}.ts`), "utf8").replace(/<!DOCTYPE TS>/, "");
  const words: Record<string, string> = {};
  for (const ctx of children(parseXml(ts), "context")) {
    const context = text(child(ctx, "name"));
    for (const m of children(ctx, "message")) {
      const key = sentenceKey({ context, source: text(child(m, "source")), comment: text(child(m, "comment")) });
      const tr = child(m, "translation");
      const type = tr?.attrs.type;
      if (!wanted.has(key) || !tr || type === "vanished" || type === "obsolete" || text(tr) === "") continue;
      words[key] = text(tr);
    }
  }
  table[lang] = words;
}
const json = JSON.stringify({ languages, words: table }, null, 1) + "\n";
if (process.argv.includes("--check")) {
  if (readFileSync(OUT, "utf8") !== json) {
    console.log(`${path.relative(ROOT, OUT)} is not what FET's translations give: run npx tsx scripts/fetlang-table.ts`);
    process.exit(1);
  }
  console.log(`- ${path.relative(ROOT, OUT)} matches FET's translations (${languages.length} languages)`);
} else {
  writeFileSync(OUT, json);
  console.log(`wrote ${path.relative(ROOT, OUT)}: ${languages.length} languages`);
}
