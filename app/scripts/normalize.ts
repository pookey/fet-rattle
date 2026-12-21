// Strips run-specific text from FET's output before comparing two runs: a port of oracle/normalize.py, so hashes agree
// with oracle/golden/manifest.json. Part of the FET web app (AGPL-3.0).
const SP = "(?:\\u202f|\\u00a0| )";
const DATE = "\\d{1,2}[/.\\-]\\d{1,2}[/.\\-]\\d{2,4}";
const TIME = "\\d{1,2}:\\d{2}(?::\\d{2})?(?:" + SP + "?[AaPp][Mm])?";
const RULES: [RegExp, string, ((p: string) => boolean) | null][] = [
  [new RegExp(DATE + ",?" + SP + "?" + TIME, "g"), "<DATETIME>", null],
  [/At time \d+ h \d+ m \d+ s/g, "At time <ELAPSED>", (p) => p.endsWith("max_placed_activities.txt")],
  [/Total searching time \(seconds\): \d+/g, "Total searching time (seconds): <N>", (p) => p === "stdout.txt"],
  [/(Complete file name, including path: )[^\r\n]*/g, "$1<PATH>", (p) => p.endsWith("file_open.log")],
];

/** The bytes with run-specific text replaced. Works on latin1 so that any byte sequence survives unchanged. */
export function normalize(relpath: string, data: Buffer): Buffer {
  let s = data.toString("latin1");
  for (const [re, rep, applies] of RULES) {
    if (!applies || applies(relpath)) {
      // The patterns are ASCII apart from the two spaces, which are matched as their UTF-8 bytes.
      const bytes = new RegExp(re.source.replaceAll("\\u202f", "\\xe2\\x80\\xaf").replaceAll("\\u00a0", "\\xc2\\xa0"), re.flags);
      s = s.replace(bytes, rep);
    }
  }
  return Buffer.from(s, "latin1");
}
