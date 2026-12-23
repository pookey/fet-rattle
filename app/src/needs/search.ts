// Finds needs (catalog.ts) from a person's own words, in the browser, with no service behind it: words are cut down to a stem,
// different words for one thing count as the same ("lecturer", "professor", "teacher"), a small typing mistake is forgiven, and
// rarer words count for more. The result is an order, not a judgement: the interface shows the best few and says so when nothing
// is close.
// Left out: other languages than English, and any understanding of "not": "not on the same day" and "on the same day" find the
// same needs, which stand next to each other.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { Need } from "./catalog.js";

/** Words that say nothing about which need it is. */
const COMMON = new Set(
  ("a an the of to in on at by for from with and or as is are be been was were will would could should can cannot cant could may might must shall do does did dont doesnt " +
    "have has had having i we me my our us you your they them their he she his her him it its this that these those there here how what which who whom when where why if so than then too very " +
    "need want like please help possible way get make made set put use using let fet timetable timetabling schedule scheduling constraint constraints rule program some any all each every shouldnt wont not no never always only just also " +
    "one hello hi thanks someone something example such want wants needs certain particular two three four five six seven ten number managing manage handling assistance question issue error avoid prevent restrict force allow ensure letting going work working works").split(" "),
);

/** Words that mean the same here; the first stands for all. Written as people type them: they are stemmed below. */
const SAME: string[] = [
  "teacher lecturer professor prof instructor tutor staff colleague faculty educator",
  "student pupil child children kid learner",
  "class form group grade year section cohort",
  "lesson period activity session course lecture subactivity seminar",
  "gap hole window idle",
  "hour slot timeslot",
  "lunch meal eat dinner canteen midday",
  "break recess playtime interval pause",
  "couple married spouse husband wife partner marriage",
  "childcare baby babysit parent",
  "shift halfday",
  "afternoon evening",
  "morning early",
  "max maximum most limit cap upto",
  "min minimum least fewest",
  "consecutive row successive continuous continuously straight",
  "off rest",
  "room classroom hall",
  "lab laboratory",
  "gym sport pe sports",
  "building campus site location branch premises",
  "travel commute commuting walk drive",
  "simultaneous simultaneously parallel together concurrent",
  "overlap clash collide conflict coincide",
  "double block two-hour",
  "elective option optional",
  "week weekly",
  "fortnight fortnightly biweekly alternate alternating rotation odd even",
  "day daily",
  "math maths mathematics",
  "meeting meet conference",
  "cover substitute standby supply duty absence absent replacement",
  "last final end finish",
  "first begin beginning start",
  "before earlier order precede",
  "after follow following afterwards",
  "hard difficult heavy demanding",
  "spread distribute distribution scatter even",
  "unavailable away busy blocked",
  "prefer preference preferred wish",
  "fix fixed lock pin",
  "assign allocate allocation choose pick select selection pool",
];

/** Turns of phrase that mean one thing, put as one word before the text is taken apart. */
const PHRASES: [RegExp, string][] = [
  [/\b(?:at|in|on) the same (?:time|hour|moment|period|slot)s?\b|\bsame (?:time|hour)s?\b|\bat once\b|\bper (?:time ?)?slot\b/g, " simultaneous "],
  [/\bsame day\b|\bone day only\b/g, " sameday "],
  [/\b(?:free|empty|spare) (?:period|hour|lesson|slot|time)s?\b/g, " gap free "],
  [/\b(?:not|non|never|avoid|no|prevent)(?: \w+)? (?:consecutive|back to back|in a row|adjacent)\b/g, " apart separate "],
  [/\bback[- ]to[- ]back\b|\bin a row\b|\bone after (?:the other|another)\b|\bnon ?stop\b/g, " consecutive "],
  [/\bhalf[- ]days?\b/g, " shift "],
  [/\blunch ?breaks?\b/g, " lunch "],
  [/\b(?:two|2|every other|every second|other) weeks?\b|\bbi-?weekly\b|\bweeks? (?:a|b)\b/g, " fortnight "],
  [/\b(?:either|any|one) of (?:the |these )?(?:two|2|several|many)\b|\bdoesn'?t matter (?:which|who)\b|\b(?:one|either) or (?:the )?other\b/g, " either "],
];

const stem = (w: string): string => {
  if (w.length <= 3) return w;
  for (const [end, put] of [["ies", "y"], ["sses", "ss"], ["ches", "ch"], ["shes", "sh"]] as const) if (w.endsWith(end) && w.length > end.length + 1) return w.slice(0, -end.length) + put;
  let s = w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") ? w.slice(0, -1) : w;
  for (const end of ["ing", "ed"]) {
    if (s.endsWith(end) && s.length - end.length >= 3) {
      s = s.slice(0, -end.length);
      if (/([^aeioulsz])\1$/.test(s)) s = s.slice(0, -1);
      break;
    }
  }
  return s.length > 3 && s.endsWith("e") ? s.slice(0, -1) : s;
};

const MEANS = new Map<string, string[]>();
for (const line of SAME) {
  const words = line.split(" ");
  for (const w of words) MEANS.set(stem(w), [...(MEANS.get(stem(w)) ?? []), stem(words[0])]);
}

/** The words of a text that matter, stemmed. Accents, case and punctuation don't count; numbers do not either. */
export function words(text: string): string[] {
  let t = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/’/g, "'");
  for (const [from, to] of PHRASES) t = t.replace(from, to);
  return t
    .replace(/'/g, "")
    .split(/[^a-z]+/)
    .filter((w) => w.length > 1 && !COMMON.has(w))
    .map(stem);
}

/** One letter wrong, missing, extra, or two swapped. */
export function nearly(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y || (x.length > 1 && x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

export interface Doc<T> {
  item: T;
  /** Texts with how much a word in each counts; a word counts once, where it counts most. */
  texts: [text: string, weight: number][];
}

export interface Index<T> {
  docs: { item: T; weights: Map<string, number>; pairs: Set<string> }[];
  /** How rare a word is: high for a word that few entries have. */
  rare: Map<string, number>;
}

const senses = (w: string) => MEANS.get(w) ?? [];
const pairsOf = (ws: string[]) => ws.slice(1).map((w, i) => `${ws[i]} ${w}`);

/** Words themselves count in full, and the shared meaning ("=teacher") nearly as much. */
const SENSE = 0.8;
/** How telling a word is taken to be when no entry has it; the words that few entries have are at about 3 to 4. */
const UNKNOWN = 2;

export function buildIndex<T>(docs: Doc<T>[]): Index<T> {
  const out: Index<T>["docs"] = [];
  const count = new Map<string, number>();
  for (const d of docs) {
    const weights = new Map<string, number>();
    const pairs = new Set<string>();
    for (const [text, weight] of d.texts) {
      const ws = words(text);
      for (const p of pairsOf(ws)) pairs.add(p);
      // A short phrase is more about each of its words than a long one.
      const x0 = weight * (1 + 0.5 / Math.max(1, ws.length));
      for (const w of ws) for (const [k, x] of [[w, x0], ...senses(w).map((s) => ["=" + s, x0 * SENSE])] as [string, number][]) if ((weights.get(k) ?? 0) < x) weights.set(k, x);
    }
    for (const k of weights.keys()) count.set(k, (count.get(k) ?? 0) + 1);
    out.push({ item: d.item, weights, pairs });
  }
  const rare = new Map([...count].map(([k, n]) => [k, Math.log(1 + docs.length / n)]));
  return { docs: out, rare };
}

export interface Hit<T> {
  item: T;
  score: number;
  /** From 0 to 1: how much of what was asked, by how telling each word is, this entry has. */
  covers: number;
}

/** The entries that match, best first. The last word may be unfinished, since people see results while they type. */
export function search<T>(index: Index<T>, query: string): Hit<T>[] {
  const asked = [...new Set(words(query))];
  if (!asked.length) return [];
  const unfinished = !/\s$/.test(query);
  const known = [...index.rare.keys()].filter((k) => !k.startsWith("="));
  // For each word asked, the index's keys it can match, and how well.
  const ways = asked.map((w, i) => {
    const keys = new Map<string, number>();
    const add = (k: string, x: number) => index.rare.has(k) && (keys.get(k) ?? 0) < x && keys.set(k, x);
    add(w, 1);
    for (const s of senses(w)) add("=" + s, 1);
    if (!keys.size) {
      if (unfinished && i === asked.length - 1 && w.length >= 2) for (const k of known) if (k.startsWith(w)) add(k, 0.8);
      if (w.length >= 4) {
        for (const k of known) if (k.length >= 4 && nearly(w, k)) {
          add(k, 0.7);
          for (const s of senses(k)) add("=" + s, 0.7);
        }
        // A mistake in a word that only the list of meanings has.
        for (const [k, ss] of MEANS) if (k.length >= 4 && nearly(w, k)) for (const s of ss) add("=" + s, 0.7);
      }
    }
    return keys;
  });
  const worth = ways.map((keys) => (keys.size ? Math.max(...[...keys.keys()].map((k) => index.rare.get(k)!)) : UNKNOWN));
  const total = worth.reduce((a, b) => a + b, 0);
  const pairs = pairsOf(words(query));
  const hits: Hit<T>[] = [];
  for (const d of index.docs) {
    let score = 0;
    let has = 0;
    ways.forEach((keys, i) => {
      let best = 0;
      for (const [k, x] of keys) best = Math.max(best, x * (d.weights.get(k) ?? 0) * index.rare.get(k)!);
      score += best;
      if (best > 0) has += worth[i];
    });
    if (!score) continue;
    for (const p of pairs) if (d.pairs.has(p)) score += 1;
    const covers = has / total;
    hits.push({ item: d.item, score: score * (0.5 + covers), covers });
  }
  return hits.sort((a, b) => b.score - a.score);
}

/** Its own words count most, then the other ways of saying it, then FET's name for the rule, for those who know it. */
export function needIndex(needs: Need[]): Index<Need> {
  return buildIndex(needs.map((n) => ({ item: n, texts: [[n.need, 1.3], ...n.say.map((s): [string, number] => [s, 1]), [n.how, 0.35], [n.answers.map((a) => a.label).join(" "), 0.2], ...n.answers.flatMap((a): [string, number][] => ("type" in a ? [[a.type.replace(/([a-z])([A-Z])/g, "$1 $2"), 0.6]] : []))] })));
}

const TEACHER = "=" + stem("teacher");
const STUDENTS = ["=" + stem("student"), "=" + stem("class")];
/** Whether a need is about teachers, students, or either. */
function about(texts: string): "teachers" | "students" | null {
  const s = new Set(words(texts).flatMap((w) => senses(w).map((x) => "=" + x)));
  const [t, c] = [s.has(TEACHER), STUDENTS.some((x) => s.has(x))];
  return t === c ? null : t ? "teachers" : "students";
}

/** The needs to show for these words: those close to the best one, `most` at the most. Empty when nothing is close. */
export function findNeeds(index: Index<Need>, query: string, most = 6): Need[] {
  // Someone asking about teachers wants the teachers' rule of two alike.
  const who = about(query);
  const hits = search(index, query).map((h) => {
    const other = about(h.item.need);
    return who && other && who !== other ? { ...h, score: h.score * 0.7 } : h;
  });
  hits.sort((a, b) => b.score - a.score);
  if (!hits.length || hits[0].covers < 0.25) return [];
  return hits.filter((h) => h.score >= hits[0].score * 0.35).slice(0, most).map((h) => h.item);
}
