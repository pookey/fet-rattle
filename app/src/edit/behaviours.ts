// The names that the file gives the mornings-afternoons behaviours of teachers (Teacher::getXmlDescription, teacher.cpp 77).
// Apart from index.ts so that the app's pages can use them.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
export const BEHAVIOURS = ["Unrestricted", "Exclusive", "One day exception", "Two days exception", "Three days exception", "Four days exception", "Five days exception"] as const;

/** The most students a room holds: MAX_ROOM_CAPACITY (timetable_defs.h), which the add-room dialog starts with. */
export const MAX_ROOM_CAPACITY = 30000;
