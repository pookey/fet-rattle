// The constraint table of FET 7.14.0, generated from its C++ source into tools/schema/ (see its README.md).
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import schemaJson from "../../../tools/schema/schema.json" with { type: "json" };
import readingJson from "../../../tools/schema/reading.json" with { type: "json" };

export type Limit = number | string | null;

export interface FieldDef {
  name: string;
  kind: string;
  tag: string;
  count_tag?: string;
  default?: number | boolean;
  min?: Limit;
  max?: Limit;
  optional?: boolean;
  skip_negative?: boolean;
}

export interface ConstraintType {
  name: string;
  xml_name: string;
  space: boolean;
  number: number;
  category: string;
  modes: string[];
  any_weight: boolean;
  skipped_for_inactive_activities: string;
  fields: FieldDef[];
  label: string;
  long_label: string;
  short_description: string;
  long_description: string;
  failures: unknown[];
}

/** One way to read an element of a constraint (reading.json, "readers"). */
export interface ReaderOp {
  tags: string[];
  op: string;
  field?: string;
  [key: string]: any;
}

export interface ReaderCheck {
  check: string;
  field?: string;
  [key: string]: any;
}

export interface ReaderProgram {
  special?: boolean;
  creates: string;
  start: Record<string, Limit | unknown[]>;
  counters: number[];
  elements: ReaderOp[];
  checks: ReaderCheck[];
}

export interface ElementRow {
  tag: string;
  when: "always" | "deprecated" | "new" | "old";
  reader: string;
  message: string | null;
}

export const CONSTRAINT_TYPES: ConstraintType[] = (schemaJson as any).constraints;
export const TYPES: Record<string, ConstraintType> = Object.fromEntries(CONSTRAINT_TYPES.map((c) => [c.name, c]));
export const READERS: Record<string, ReaderProgram> = (readingJson as any).readers;

/** For each part (time, space), the rows that can read an element, by its tag, in order. */
export const DISPATCH: Record<"time" | "space", Map<string, ElementRow[]>> = { time: new Map(), space: new Map() };
for (const part of ["time", "space"] as const) {
  for (const row of (readingJson as any).elements[part] as ElementRow[]) {
    const list = DISPATCH[part].get(row.tag) ?? [];
    list.push(row);
    DISPATCH[part].set(row.tag, list);
  }
}

export { evalLimit } from "./limit.js";
