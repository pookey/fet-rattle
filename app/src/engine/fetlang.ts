// FET's languages for the files it writes (fet-cl's --language), and the few sentences of FET's that the app reads back from those
// files (src/worker/main.ts, readResult) in each language, so that a timetable made in German or Japanese reads as one made in
// English. fetlang.json holds the translations, written from FET's own (translations/fet_*.ts) by scripts/fetlang-table.ts.
// Left out: the app's own screens stay in English.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import TABLE from "./fetlang.json" with { type: "json" };

export interface Sentence {
  context: string;
  source: string;
  comment?: string;
}

/** What the app reads, with the place FET writes each. */
export const SOFT_BROKEN = { context: "TimetableExport", source: "Number of broken soft constraints: %1" }; // timetableexport.cpp 2066
export const SOFT_TOTAL = { context: "TimetableExport", source: "Total soft conflicts: %1" }; // 2067
export const SOFT_LIST = { context: "TimetableExport", source: "Soft conflicts list (in descending order):" }; // 2068
export const END_OF_FILE = { context: "TimetableExport", source: "End of file." }; // 2071
// logs/difficult_activities.txt (src/cl/fetcl.cpp): after "Impossible" in TimetableExport's words (4854, 4858), after
// "Time exceeded" in FetTranslate's (4996, 5012, 5016).
const ID = "Id: %1 (%2)";
const ID_COMMENT = "%1 is id of activity, %2 is detailed description of activity";
export const DIFFICULT_NO = [
  { context: "TimetableExport", source: "No: %1" },
  { context: "FetTranslate", source: "No: %1" },
];
export const DIFFICULT_ID = [
  { context: "TimetableExport", source: ID, comment: ID_COMMENT },
  { context: "FetTranslate", source: ID, comment: ID_COMMENT },
];
export const COMMA = { context: "PunctuationMarks", source: ",", comment: "Comma" }; // timetable_defs.cpp, translatedComma
// src/cl/messageboxescl.cpp, the files logs/errors.txt and logs/warnings.txt.
export const MSG_TITLE = { context: "FetCommandLine", source: "Title: %1" };
export const MSG_MESSAGE = { context: "FetCommandLine", source: "Message: %1" };
export const MSG_BUTTONS = [0, 1, 2].map((n) => ({ context: "FetCommandLine", source: `Button ${n} text: %1` }));
export const MSG_DEFAULT = { context: "FetCommandLine", source: "Default button: %1" };
export const MSG_PRESSING = { context: "FetCommandLine", source: "Pressing default button %1" };

export const FET_SENTENCES: Sentence[] = [SOFT_BROKEN, SOFT_TOTAL, SOFT_LIST, END_OF_FILE, ...DIFFICULT_NO, ...DIFFICULT_ID, COMMA, MSG_TITLE, MSG_MESSAGE, ...MSG_BUTTONS, MSG_DEFAULT, MSG_PRESSING];

export function sentenceKey(s: Sentence): string {
  return `${s.context}|${s.source}|${s.comment ?? ""}`;
}

/** The languages fet-cl takes, in its order (src/cl/fetcl.cpp, initLanguagesSet). */
export const FET_LANGUAGES: string[] = TABLE.languages;

/** FET's names for them, from its Language menu (src/interface/fetmainform.cpp, populateLanguagesMap). */
const NAMES: Record<string, string> = {
  en_US: "US English", en_GB: "British English", ar: "عربي", ca: "Català", de: "Deutsch", el: "Ελληνικά", es: "Español", fr: "Français",
  id: "Indonesia", it: "Italiano", ro: "Română", uk: "Українська", pt_BR: "Português Brasil", da: "Dansk", sr: "Српски", gl: "Galego",
  vi: "Tiếng Việt", sq: "Shqip", zh_TW: "正體字型", cs: "Český", ja: "日本語", ru: "Русский", bg: "Български", bs: "Bosanski", tr: "Türkçe",
  hu: "Hungarian", lt: "Lithuanian", mk: "Macedonian", ms: "Malay", nl: "Dutch", pl: "Polish", fa: "Persian", si: "Sinhala", sk: "Slovak",
  he: "Hebrew", uz: "Uzbek", zh_CN: "Chinese Simplified", eu: "Basque",
};

/** As FET's menu lists them: sorted by code (a QMap), each as "code name". */
export const LANGUAGE_CHOICES = [...FET_LANGUAGES].sort().map((value) => ({ value, label: `${value} ${NAMES[value] ?? value}` }));

/** FET's name for a language, as its menu shows it. */
export function languageName(code: string): string {
  return NAMES[code] ?? code;
}

const WORDS = TABLE.words as Record<string, Record<string, string>>;

/** The ways a sentence can be written in this language's files: FET's English one, and the translation where there is one.
 * Several sentences, for one written in more than one place: the ways of each. */
export function variants(s: Sentence | Sentence[], lang?: string): string[] {
  const out: string[] = [];
  for (const one of Array.isArray(s) ? s : [s]) {
    const t = lang ? WORDS[lang]?.[sentenceKey(one)] : undefined;
    for (const v of t ? [one.source, t] : [one.source]) if (!out.includes(v)) out.push(v);
  }
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A regular expression's source that matches the sentence in either of its forms, with %1, %2... replaced by the given patterns. */
export function pattern(s: Sentence | Sentence[], lang: string | undefined, args: string[] = []): string {
  const one = (v: string) => escape(v).replace(/%(\d)/g, (_, n: string) => args[Number(n) - 1] ?? ".*?");
  return `(?:${variants(s, lang).map(one).join("|")})`;
}

/** A regular expression's source for the part of the sentence before %1, in either of its forms. */
export function before(s: Sentence | Sentence[], lang: string | undefined): string {
  return `(?:${variants(s, lang).map((v) => escape(v.slice(0, v.indexOf("%1") < 0 ? v.length : v.indexOf("%1")))).join("|")})`;
}

/** The `k` captures of a match of `pattern(..., args)` with `k` capturing args, whichever form of the sentence matched: each
 * form has its own groups, in order. */
export function captures(m: RegExpExecArray | RegExpMatchArray, k: number): string[] {
  for (let at = 1; at + k <= m.length; at += k) if (m[at] !== undefined) return m.slice(at, at + k) as string[];
  return [];
}
