// Reading FET's files in its languages (src/engine/fetlang.ts, src/translator/results.ts).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { describe, expect, it } from "vitest";
import { FET_LANGUAGES, LANGUAGE_CHOICES, languageName, variants, SOFT_TOTAL, DIFFICULT_ID, DIFFICULT_NO, COMMA } from "../src/engine/fetlang.js";
import { outputArgs, outputProblem } from "../src/engine/fetoutput.js";
import { readDifficult, readFetMessages, readSoftConflicts } from "../src/translator/results.js";

// As fet-cl 7.14.1 writes them with --language=ja and --language=de (its words, from translations/fet_ja.ts and fet_de.ts; the
// list's heading and Japanese's comma aren't translated, so they are in English).
const SOFT_JA = "\uFEFFx.fet の衝突\n\nソフト制約が壊れている数：2\nソフト衝突の総数：1.5\n\nSoft conflicts list (in descending order):\n\nA\nB\n\nEnd of file.\n";
const SOFT_DE =
  "\uFEFFKonflikte von x.fet\nErstellt mit FET 7.14.1 am 22.12.26 21:40\n\nAnzahl an verletzten weichen Einschränkungen: 2\nWeiche Konflikte insgesamt: 0\n\n" +
  "Soft conflicts list (in descending order):\n\nDie Zeiteinschränkung A\nDie Zeiteinschränkung B\n\nEnde der Datei.\n";

describe("FET's languages", () => {
  it("are fet-cl's, each with FET's name, in FET's menu order", () => {
    expect(FET_LANGUAGES).toHaveLength(38);
    expect(FET_LANGUAGES[0]).toBe("en_US");
    expect(LANGUAGE_CHOICES.map((c) => c.value)).toEqual([...FET_LANGUAGES].sort());
    expect(languageName("de")).toBe("Deutsch");
    expect(languageName("ja")).toBe("日本語");
  });
  it("are passed to fet-cl as --language, and only those", () => {
    expect(outputArgs({ language: "de" })).toEqual(["--language=de"]);
    expect(outputArgs({ language: "en_US" })).toEqual([]);
    expect(outputProblem({ language: "xx" })).toMatch(/can't be "xx"/);
    expect(outputProblem({ language: "pt_BR" })).toBeNull();
  });
  it("have FET's English sentence and the translation, if any", () => {
    expect(variants(SOFT_TOTAL, "ja")).toEqual(["Total soft conflicts: %1", "ソフト衝突の総数：%1"]);
    expect(variants(SOFT_TOTAL, "nl")).toEqual(["Total soft conflicts: %1"]);
    expect(variants(SOFT_TOTAL)).toEqual(["Total soft conflicts: %1"]);
    expect(variants(DIFFICULT_ID, "ja")).toEqual(["Id: %1 (%2)", "アId:%1（%2）"]);
  });
});

describe("FET's files in another language", () => {
  it("read the soft conflicts, also where a sentence isn't translated", () => {
    expect(readSoftConflicts(SOFT_JA, "ja")).toEqual({ broken: 2, total: "1.5", list: ["A", "B"] });
    expect(readSoftConflicts(SOFT_DE, "de")).toEqual({ broken: 2, total: "0", list: ["Die Zeiteinschränkung A", "Die Zeiteinschränkung B"] });
    expect(readSoftConflicts(SOFT_DE)).toBeNull();
  });
  it("read the difficult activities after Impossible and after a time-out", () => {
    const impossible = "Bitte überprüfen Sie:\n\nNr.: 1, ID: 12 (T: A)\nNr.: 2, ID: 7 (T: B)\n";
    expect(readDifficult(impossible, "de")).toEqual({ suspect: null, chain: [12, 7] });
    const ja = "最初の3個:\n\nアId:5（T）\n\n----------\n\n順番:\n\n番号: 1, アId:5（T）\n番号: 2, アId:9（U）\n";
    expect(readDifficult(ja, "ja")).toEqual({ suspect: 5, chain: [5, 9] });
    expect(readDifficult(ja)).toEqual({ suspect: null, chain: [] });
  });
  it("read the difficult activities with a translated comma (Arabic's)", () => {
    expect(variants(COMMA, "ar")).toEqual([",", "،"]);
    const line = (n: number, id: number) =>
      `${variants(DIFFICULT_NO, "ar").at(-1)!.replace("%1", String(n))}، ${variants(DIFFICULT_ID, "ar").at(-1)!.replace("%1", String(id)).replace("%2", "T")}`;
    expect(readDifficult(`x\n\n${line(1, 3)}\n${line(2, 8)}\n`, "ar")).toEqual({ suspect: null, chain: [3, 8] });
  });
  it("read FET's messages", () => {
    const ja = "\uFEFFタイトル：FET 警告\nメッセージ：一行目\n二行目\nテキストのボタン0：OK\nデフォルトボタン：0\n\nタイトル：B\nメッセージ：もう一つ\n\n";
    expect(readFetMessages(ja, "ja")).toEqual(["一行目\n二行目", "もう一つ"]);
  });
});
