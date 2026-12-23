// Everyday needs, and which of FET's constraints covers each. People know what they want ("two teachers who are a couple must
// never work the same shift") and not which of FET's 357 constraints says it, as FET's forum shows ("Help setting constraints for
// married teachers", "How to set Either/Or availability for teacher", "Max beginnings at third, fourth hour").
//
// Only data, and small functions that fill in a constraint's form for the timetable at hand; no interface code, so help pages and
// guides can use it too. search.ts finds a need from a person's own words. Answers come from FET 7.14.1's source and dialogs, and
// from its authors' replies in the forum threads listed (numbers for index.php?topic=N.0 on FET's forum). scripts/needs-check.ts
// runs FET with these rules filled in as here and checks that its timetables then do what the need says; `checked` in
// docs/status/find-rule.md lists which.
// Left out: needs that only FET's rarer modes have (terms, block planning), and most of the 357 constraints, which the
// "Add" dialog lists by FET's names.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import type { FetModel, Slot } from "../translator/model.js";

export type Values = Record<string, unknown>;

/** A constraint that answers a need. */
export interface Rule {
  /** Its name in tools/schema/schema.json. */
  type: string;
  /** What to call it here, for whom it is: "One teacher, or several". */
  label: string;
  /** Another one for the mornings-afternoons mode, where FET's "day" is half a day; null: none there. */
  halves?: string | null;
  /** Values to start the form with, where they differ from FET's own starting values. */
  start?: (m: FetModel) => Values;
  weight?: number;
}

/** A page of the app, or one of its tools, that answers a need. */
export interface Place {
  /** Under the timetable's address, such as "data/teachers". */
  page: string;
  label: string;
}

/** A form of the app's own that writes several constraints at once (src/edit/shifts.ts). */
export interface Tool {
  tool: "keepApart" | "oneShift";
  label: string;
}

export type Answer = Rule | Place | Tool;

export interface Need {
  id: string;
  topic: Topic;
  /** The need, as a sentence someone would say. */
  need: string;
  /** Other ways of saying it, for the search only. */
  say: string[];
  /** How to meet it, in a sentence or two. */
  how: string;
  /** What often goes wrong. */
  care?: string;
  /** FET has nothing for this; `how` gives the closest. */
  cannot?: boolean;
  answers: Answer[];
  /** Threads on FET's forum about it. */
  forum?: number[];
  /** The answer on the Help page (src/help/questions.md) that says more. */
  help?: string;
}

export const TOPICS = ["Teachers' days and hours", "Teachers' free time", "Students' days", "When lessons happen", "Lessons that belong together", "Rooms and buildings"] as const;
export type Topic = (typeof TOPICS)[number];

export const isRule = (a: Answer): a is Rule => "type" in a;
export const isPlace = (a: Answer): a is Place => "page" in a;
export const isTool = (a: Answer): a is Tool => "tool" in a;

// ---- filling in times. In the mornings-afternoons mode a FET day is half a real day: 0 is Monday's morning, 1 its afternoon.

const isHalves = (m: FetModel) => m.mode === "Mornings_Afternoons";
const H = (m: FetModel) => m.hours.length;
const between = (days: number[], from: number, to: number): Slot[] => days.flatMap((day) => Array.from({ length: Math.max(0, to - from) }, (_, i) => ({ day, hour: from + i })));
const allDays = (m: FetModel) => m.days.map((_, i) => i);
export const everyTime = (m: FetModel) => between(allDays(m), 0, H(m));
/** The FET days of a real day, counted from the first; from the last if negative. */
function realDay(m: FetModel, n: number): number[] {
  const size = isHalves(m) ? 2 : 1;
  const count = Math.floor(m.days.length / size);
  const d = n < 0 ? count + n : n;
  return Array.from({ length: size }, (_, i) => d * size + i).filter((x) => x >= 0 && x < m.days.length);
}
/** The first hour of the second half of the day, to start a form with; the person moves it to where theirs is. */
export const middle = (m: FetModel) => Math.max(1, Math.ceil(H(m) / 2));
const mornings = (m: FetModel) => (isHalves(m) ? between(allDays(m).filter((d) => d % 2 === 0), 0, H(m)) : between(allDays(m), 0, middle(m)));
const lastHour = (m: FetModel) => between(allDays(m), H(m) - 1, H(m));
/** Two hours around the middle of the day. */
const lunch = (m: FetModel): Values => ({ IntervalStart: Math.max(0, middle(m) - 1), IntervalEnd: Math.min(H(m), middle(m) + 1), MaxHoursDaily: 1 });
const atMostHours = (field: string, n: number) => (m: FetModel): Values => ({ [field]: Math.min(n, H(m)) });
const realDays = (m: FetModel) => (isHalves(m) ? Math.floor(m.days.length / 2) : m.days.length);

const ONE_TEACHER = "One teacher, or several";
const ALL_TEACHERS = "Every teacher";
const ONE_SET = "One class or year, or several";
const ALL_SETS = "All students";

export const NEEDS: Need[] = [
  // ---- teachers' days and hours
  {
    id: "teacher-away",
    topic: "Teachers' days and hours",
    need: "A teacher can't come at certain times",
    say: ["teacher not available on Friday afternoon", "teacher only works mornings", "part time teacher works Monday to Wednesday", "block out times for a teacher", "teacher has another job or a medical appointment", "teacher leaves at 2 on Thursdays"],
    how: "In the list of teachers, open the teacher's menu and choose \"Unavailable times\". Mark each time as \"can't\" and add the reason.",
    care: "Each time you close makes the timetable harder to find. Mark only what is really impossible as \"can't\".",
    answers: [{ page: "data/teachers", label: "Go to the teachers" }],
  },
  {
    id: "teacher-rather-not",
    topic: "Teachers' days and hours",
    need: "A teacher would rather not teach at certain times, but could",
    say: ["teacher prefers not to teach first lesson", "teacher wishes and preferences", "teacher would like Friday afternoon free if possible", "soft unavailable times", "nice to have not required"],
    how: "In the list of teachers, choose \"Unavailable times\" and mark the times as \"would rather not\". FET then tries to keep them free, and says so if it couldn't.",
    answers: [{ page: "data/teachers", label: "Go to the teachers" }],
    forum: [7059],
  },
  {
    id: "teacher-few-days",
    topic: "Teachers' days and hours",
    need: "A teacher should come in on only a few days",
    say: ["part time teacher works three days any days", "maximum days per week for a teacher", "teacher travels far and wants fewer days at school", "squeeze a teacher's lessons into 2 days", "limit working days"],
    how: "Set the most days a week the teacher may work. FET chooses which days.",
    care: "Check that the lessons fit: a teacher with 14 hours can't fit them into two days of six.",
    answers: [{ type: "TeacherMaxDaysPerWeek", halves: "TeacherMaxRealDaysPerWeek", label: ONE_TEACHER, start: (m) => ({ MaxDaysPerWeek: Math.min(3, realDays(m)) }) }],
  },
  {
    id: "teacher-day-off",
    topic: "Teachers' days and hours",
    need: "A teacher should have a day off, on any day",
    say: ["one free day a week for every teacher", "rest day", "teachers want a whole day without lessons", "weekly day off chosen by the program"],
    how: "Set the most days a week to one fewer than the days in your week. FET chooses which day is free.",
    answers: [
      { type: "TeacherMaxDaysPerWeek", halves: "TeacherMaxRealDaysPerWeek", label: ONE_TEACHER, start: (m) => ({ MaxDaysPerWeek: Math.max(1, realDays(m) - 1) }) },
      { type: "TeachersMaxDaysPerWeek", halves: "TeachersMaxRealDaysPerWeek", label: ALL_TEACHERS, start: (m) => ({ MaxDaysPerWeek: Math.max(1, realDays(m) - 1) }) },
    ],
    forum: [6963],
  },
  {
    id: "teacher-day-off-either",
    topic: "Teachers' days and hours",
    need: "A teacher's day off must be one of two days, such as Monday or Friday",
    say: ["pick 1 rest day between 2 suggested days", "free on either Monday or Friday", "long weekend for a teacher", "either or availability", "available Wednesday or Thursday but not both", "one day or the other"],
    how: "Mark the first day's times as the first set, and the other day's as the second. The teacher then works in at most one of the two sets.",
    care: "It works for parts of days too, such as \"late on Wednesday or on Thursday, not both\": mark only those hours.",
    answers: [{ type: "TeacherPairOfMutuallyExclusiveSetsOfTimeSlots", label: ONE_TEACHER, start: (m) => ({ FirstSlots: between(realDay(m, 0), 0, H(m)), SecondSlots: between(realDay(m, -1), 0, H(m)) }) }],
    forum: [6963, 6922, 6759],
  },
  {
    id: "teacher-no-consecutive-days",
    topic: "Teachers' days and hours",
    need: "A teacher shouldn't work two days in a row",
    say: ["day of rest between working days", "no consecutive days for a teacher", "a day between days of work", "alternate working days"],
    how: "Choose the teacher. FET never puts their lessons on two days next to each other.",
    answers: [
      { type: "TeacherNoTwoConsecutiveDays", halves: null, label: ONE_TEACHER },
      { type: "TeachersNoTwoConsecutiveDays", halves: null, label: ALL_TEACHERS },
    ],
  },
  {
    id: "teacher-late-some-days",
    topic: "Teachers' days and hours",
    need: "A teacher may stay late, or start early, on only some days",
    say: ["teacher finishes early two days a week but any two days", "at most two afternoons a week", "only one late day", "starts at the fourth hour on one day only", "limit afternoons for a teacher", "first lesson at most twice a week", "leave early on some days"],
    how: "Give the hours in question, such as from the sixth hour to the end of the day, and on how many days a week the teacher may have lessons in them. FET chooses the days.",
    care: "The end hour isn't included: for the fourth and fifth hours, choose the fourth as the start and the sixth as the end.",
    answers: [
      { type: "TeacherIntervalMaxDaysPerWeek", halves: "TeacherAfternoonIntervalMaxDaysPerWeek", label: ONE_TEACHER, start: (m) => ({ IntervalStart: isHalves(m) ? 0 : middle(m), IntervalEnd: H(m), MaxDaysPerWeek: Math.min(2, realDays(m)) }) },
      { type: "TeachersIntervalMaxDaysPerWeek", halves: "TeachersAfternoonIntervalMaxDaysPerWeek", label: ALL_TEACHERS, start: (m) => ({ IntervalStart: isHalves(m) ? 0 : middle(m), IntervalEnd: H(m), MaxDaysPerWeek: Math.min(2, realDays(m)) }) },
    ],
    forum: [6691, 6762],
  },
  {
    id: "one-shift",
    topic: "Teachers' days and hours",
    need: "A teacher should work mornings or afternoons, but not both on the same day",
    say: ["one shift a day", "either the morning shift or the evening shift", "not morning and afternoon on the same day", "half days only", "no split shifts"],
    how: "Choose the teachers and the hour at which the second shift starts. The app adds one constraint for each day, so that the teacher works in one shift at most.",
    answers: [{ tool: "oneShift", label: "Set it up" }],
  },
  {
    id: "couple-apart",
    topic: "Teachers' days and hours",
    need: "Two teachers must never work the same shift, or the same day",
    say: ["married teachers with small children", "a couple who can't work the same shift", "husband and wife take turns at home with the baby", "part time teaching couple only one at school", "job share", "two teachers on different days", "two teachers should not be in school together", "childcare parents both teach", "spouses partners never at the same time"],
    how: "Choose the teachers and where each shift starts. The app marks their lessons with an activity tag and adds one constraint for each shift, so that only one of them teaches in it. FET chooses who.",
    care: "Lessons you add later don't have the tag yet. Set this up again after adding some, and the app replaces what it wrote before.",
    answers: [{ tool: "keepApart", label: "Set it up" }],
    forum: [6853, 6858],
  },
  {
    id: "couple-together",
    topic: "Teachers' days and hours",
    need: "Two teachers want to work the same days or shifts",
    say: ["couple wants the same free time", "teachers who share a car to school", "carpool lift together", "same timetable for two teachers", "same days off as a colleague"],
    how: "FET has no rule for this. The closest is to choose the days yourself and give both teachers the same unavailable times.",
    cannot: true,
    answers: [{ page: "data/teachers", label: "Go to the teachers" }],
    forum: [6853],
  },
  {
    id: "teacher-max-hours",
    topic: "Teachers' days and hours",
    need: "A teacher shouldn't have too many lessons in a day",
    say: ["maximum hours per day for a teacher", "no more than 5 lessons daily", "teacher overloaded on Mondays", "spread a teacher's work evenly over the week", "balance workload across days"],
    how: "Set the most hours a day.",
    care: "Leave some room: the week's hours divided by the working days, rounded up, is the least that can work.",
    answers: [
      { type: "TeacherMaxHoursDaily", halves: "TeacherMaxHoursDailyRealDays", label: ONE_TEACHER, start: atMostHours("MaxHoursDaily", 5) },
      { type: "TeachersMaxHoursDaily", halves: "TeachersMaxHoursDailyRealDays", label: ALL_TEACHERS, start: atMostHours("MaxHoursDaily", 5) },
    ],
  },
  {
    id: "teacher-min-hours",
    topic: "Teachers' days and hours",
    need: "A teacher shouldn't come in for just one lesson",
    say: ["minimum hours per day for a teacher", "at least two lessons on a working day", "not worth the journey for a single period", "avoid days with one hour", "only teaches 1 lesson in a day"],
    how: "Set the fewest hours a day, and leave \"Allow empty days\" on, so that a day with no lessons is still fine.",
    answers: [
      { type: "TeacherMinHoursDaily", halves: "TeacherMinHoursDailyRealDays", label: ONE_TEACHER, start: () => ({ MinHoursDaily: 2, AllowEmptyDays: true }) },
      { type: "TeachersMinHoursDaily", halves: "TeachersMinHoursDailyRealDays", label: ALL_TEACHERS, start: () => ({ MinHoursDaily: 2, AllowEmptyDays: true }) },
    ],
    forum: [6864],
  },
  {
    id: "teacher-long-day",
    topic: "Teachers' days and hours",
    need: "A teacher shouldn't be at school from the first hour to the last",
    say: ["long days for teachers", "maximum span per day", "from 8 to 14 only one day a week", "limit the time between first and last lesson", "in school all day with gaps"],
    how: "Set the most hours from the start of the first lesson to the end of the last one, free hours between them included.",
    care: "\"Allow one day exception\" lets one day a week be an hour longer.",
    answers: [
      { type: "TeacherMaxSpanPerDay", halves: "TeacherMaxSpanPerRealDay", label: ONE_TEACHER, start: (m) => ({ MaxSpanPerDay: Math.max(1, isHalves(m) ? 2 * H(m) - 2 : H(m) - 1) }) },
      { type: "TeachersMaxSpanPerDay", halves: "TeachersMaxSpanPerRealDay", label: ALL_TEACHERS, start: (m) => ({ MaxSpanPerDay: Math.max(1, isHalves(m) ? 2 * H(m) - 2 : H(m) - 1) }) },
    ],
    forum: [6962],
  },
  {
    id: "teacher-night-rest",
    topic: "Teachers' days and hours",
    need: "A teacher who finishes late shouldn't start early the next day",
    say: ["enough rest between evening and next morning", "minimum resting hours between days", "night classes then morning classes", "eleven hours of rest"],
    how: "Set the fewest hours between the end of one day's lessons and the start of the next day's. It counts your timetable's hours: those left after the last lesson, and those before the first one the next day.",
    care: "\"Circular\" also counts from the last day of the week to the first. Turn it off if there is a weekend between them.",
    answers: [
      { type: "TeacherMinRestingHours", halves: null, label: ONE_TEACHER, start: () => ({ MinRestingHours: 2, Circular: false }) },
      { type: "TeachersMinRestingHours", halves: null, label: ALL_TEACHERS, start: () => ({ MinRestingHours: 2, Circular: false }) },
    ],
  },
  {
    id: "teacher-chosen",
    help: "choose-teacher",
    topic: "Teachers' days and hours",
    need: "Either of two teachers could take a class, and the program should choose",
    say: ["dynamic allocation of teachers", "assign teachers automatically", "any art teacher can teach this", "it doesn't matter which teacher", "choose the teacher for me"],
    how: "FET can't choose teachers: each lesson's teachers are fixed before it starts. Share the classes out first, in activity planning, where changing or swapping teachers is quick.",
    cannot: true,
    answers: [{ page: "planning", label: "Go to activity planning" }],
    forum: [5926, 4066, 4365],
  },

  // ---- teachers' free time
  {
    id: "teacher-gaps",
    topic: "Teachers' free time",
    need: "Teachers shouldn't have many free periods between lessons",
    say: ["fewer gaps", "too many holes in the timetable", "windows between classes", "waiting around between lessons", "idle time", "compact timetable for teachers", "free hours in the middle of the day"],
    how: "Set the most gaps a week. A gap is a free hour between two of the teacher's lessons on the same day.",
    care: "This is one of the hardest rules for FET. Start with a generous number for everyone and lower it once a timetable is found.",
    answers: [
      { type: "TeachersMaxGapsPerWeek", halves: "TeachersMaxGapsPerWeekForRealDays", label: ALL_TEACHERS, start: () => ({ MaxGaps: 3 }) },
      { type: "TeacherMaxGapsPerWeek", halves: "TeacherMaxGapsPerWeekForRealDays", label: ONE_TEACHER, start: () => ({ MaxGaps: 3 }) },
      { type: "TeachersMaxGapsPerDay", halves: "TeachersMaxGapsPerRealDay", label: "Every teacher, for each day", start: () => ({ MaxGaps: 1 }) },
    ],
  },
  {
    id: "teacher-two-gaps-in-a-row",
    topic: "Teachers' free time",
    need: "No teacher should have two free periods in a row",
    say: ["two consecutive free periods", "double gap", "not two free hours one after the other"],
    how: "FET has no rule for just this. The closest is at most one gap a day, which also rules out two separate gaps on one day.",
    cannot: true,
    answers: [
      { type: "TeachersMaxGapsPerDay", halves: "TeachersMaxGapsPerRealDay", label: ALL_TEACHERS, start: () => ({ MaxGaps: 1 }) },
      { type: "TeacherMaxGapsPerDay", halves: "TeacherMaxGapsPerRealDay", label: ONE_TEACHER, start: () => ({ MaxGaps: 1 }) },
    ],
    forum: [6828],
  },
  {
    id: "teacher-lunch",
    topic: "Teachers' free time",
    need: "A teacher needs a free lunch hour every day",
    say: ["lunch break for teachers", "one of period 5 or 6 must be free", "time to eat", "free at either 12 or 1", "assign lunch times", "midday break that can move"],
    how: "Give the hours when lunch can be, such as the fifth and sixth, and the most lessons in them: one fewer than the hours. One of them then stays free each day.",
    care: "If the teacher works before and after lunch, the free hour counts as a gap, so allow for it in rules about gaps. If everyone has lunch at the same time, a break is simpler.",
    answers: [
      { type: "TeachersMaxHoursDailyInInterval", halves: "TeachersMinRestingHoursBetweenMorningAndAfternoon", label: ALL_TEACHERS, start: (m) => (isHalves(m) ? { MinRestingHours: 1 } : lunch(m)) },
      { type: "TeacherMaxHoursDailyInInterval", halves: "TeacherMinRestingHoursBetweenMorningAndAfternoon", label: ONE_TEACHER, start: (m) => (isHalves(m) ? { MinRestingHours: 1 } : lunch(m)) },
    ],
    forum: [6960, 6910, 7006],
  },
  {
    id: "teacher-breather",
    topic: "Teachers' free time",
    need: "A teacher shouldn't teach too many lessons without a break",
    say: ["maximum hours continuously", "no more than three lessons in a row", "a rest after 3 hours of teaching", "teaching non stop", "back to back lessons"],
    how: "Set the most hours in a row.",
    care: "It creates gaps, so don't combine it with zero gaps for teachers who have long days.",
    answers: [
      { type: "TeachersMaxHoursContinuously", halves: "TeachersMaxHoursContinuously", label: ALL_TEACHERS, start: atMostHours("MaxHoursContinuously", 3) },
      { type: "TeacherMaxHoursContinuously", halves: "TeacherMaxHoursContinuously", label: ONE_TEACHER, start: atMostHours("MaxHoursContinuously", 3) },
    ],
  },
  {
    id: "meeting",
    topic: "Teachers' free time",
    need: "Some teachers need a common free hour for a meeting each week",
    say: ["department meeting time", "staff meeting", "teachers free at the same time", "common planning period", "team coordination hour", "maths teachers all free together"],
    how: "Add an activity with those teachers and no students, one hour long. FET finds an hour when all of them are free and keeps it for the meeting.",
    care: "The meeting counts as one of their hours in rules about hours a day and gaps.",
    answers: [
      { page: "data/activities", label: "Go to the activities" },
      { page: "meet", label: "Find a time to meet" },
    ],
    forum: [3063],
  },
  {
    id: "cover",
    topic: "Teachers' free time",
    need: "Some teachers must be free every hour, to cover for absences",
    say: ["at least two teachers on standby in every slot", "cover teachers each hour", "substitute teacher available", "supply", "duty teachers on call", "reserve"],
    how: "Limit how many lessons happen at once: choose all activities and all times, and set the most at once to the number of teachers less those you want free.",
    care: "A lesson with two teachers counts once. If you have many of those, set the number lower. It counts teachers who are at home as free, too.",
    answers: [{ type: "ActivitiesMaxSimultaneousInSelectedTimeSlots", label: "Set it up", start: (m) => ({ ActivityIds: m.activities.map((a) => a.id), Slots: everyTime(m), MaxSimultaneous: Math.max(1, m.teachers.length - 2) }) }],
    forum: [6692],
  },

  // ---- students' days
  {
    id: "students-gaps",
    topic: "Students' days",
    need: "Students shouldn't have free periods between lessons",
    say: ["no gaps for students", "no holes in the class timetable", "children can't be left unsupervised", "windows in a class's day", "continuous lessons for pupils"],
    how: "Set the most gaps a week to 0. A gap is a free hour between two of the class's lessons on the same day; a break doesn't count.",
    care: "It says nothing about starting late. Add \"Students should start at the first hour\" too.",
    answers: [
      { type: "StudentsMaxGapsPerWeek", halves: "StudentsMaxGapsPerWeekForRealDays", label: ALL_SETS, start: () => ({ MaxGaps: 0 }) },
      { type: "StudentsSetMaxGapsPerWeek", halves: "StudentsSetMaxGapsPerWeekForRealDays", label: ONE_SET, start: () => ({ MaxGaps: 0 }) },
    ],
  },
  {
    id: "students-start",
    topic: "Students' days",
    need: "Students should start at the first hour every day",
    say: ["no late starts for classes", "begin early", "all classes start at 8", "day begins with first period", "class may start at second hour once a week", "start together in the morning"],
    how: "Set how many days a week a class may start at the second hour instead: 0 for none.",
    care: "FET suggests raising this number first when no timetable is found.",
    answers: [
      { type: "StudentsEarlyMaxBeginningsAtSecondHour", halves: "StudentsMorningsEarlyMaxBeginningsAtSecondHour", label: ALL_SETS, start: () => ({ MaxBeginningsAtSecondHour: 0 }) },
      { type: "StudentsSetEarlyMaxBeginningsAtSecondHour", halves: "StudentsSetMorningsEarlyMaxBeginningsAtSecondHour", label: ONE_SET, start: () => ({ MaxBeginningsAtSecondHour: 0 }) },
    ],
  },
  {
    id: "students-start-later",
    topic: "Students' days",
    need: "A class may start later, but no later than the third hour",
    say: ["max beginnings at third or fourth hour", "older students can come in later", "start no later than third period", "latest start for a year group"],
    how: "Choose all the class's activities, mark that hour on every day, and set the fewest hours used to the number of days. The class then has a lesson at that hour every day, so it has started by then.",
    care: "It needs the class to come every day.",
    answers: [{ type: "ActivitiesOccupyMinTimeSlotsFromSelection", halves: null, label: "Set it up", start: (m) => ({ Slots: between(allDays(m), Math.min(2, H(m) - 1), Math.min(2, H(m) - 1) + 1), MinOccupiedTimeSlots: m.days.length }) }],
    forum: [6925],
  },
  {
    id: "students-max-hours",
    topic: "Students' days",
    need: "Students shouldn't have too many lessons in a day",
    say: ["maximum hours per day for a class", "shorter days for young children", "no more than six periods daily", "balance the class's days", "tired pupils"],
    how: "Set the most hours a day.",
    care: "The week's hours divided by the days, rounded up, is the least that can work.",
    answers: [
      { type: "StudentsSetMaxHoursDaily", halves: "StudentsSetMaxHoursDailyRealDays", label: ONE_SET, start: atMostHours("MaxHoursDaily", 6) },
      { type: "StudentsMaxHoursDaily", halves: "StudentsMaxHoursDailyRealDays", label: ALL_SETS, start: atMostHours("MaxHoursDaily", 6) },
    ],
  },
  {
    id: "students-min-hours",
    topic: "Students' days",
    need: "Students shouldn't have very short days",
    say: ["minimum hours per day for a class", "at least four lessons every day", "equal days for pupils", "class sent home too early", "even out the length of days"],
    how: "Set the fewest hours a day.",
    care: "Leave \"Allow empty days\" off if they must come every day.",
    answers: [
      { type: "StudentsMinHoursDaily", halves: null, label: ALL_SETS, start: (m) => ({ MinHoursDaily: Math.min(4, H(m)), AllowEmptyDays: false }) },
      { type: "StudentsSetMinHoursDaily", halves: null, label: ONE_SET, start: (m) => ({ MinHoursDaily: Math.min(4, H(m)), AllowEmptyDays: false }) },
    ],
  },
  {
    id: "students-away",
    topic: "Students' days",
    need: "A class can't have lessons at certain times",
    say: ["class not available", "students at sport or on work placement on Wednesday afternoon", "school closes early on Friday for the little ones", "year group finishes at noon", "shorter Saturdays", "swimming outside school"],
    how: "Mark the times when the class is away.",
    care: "A class has one such constraint: if it has one already, change that one in the list of time constraints.",
    answers: [{ type: "StudentsSetNotAvailableTimes", label: ONE_SET }],
  },
  {
    id: "everyone-break",
    topic: "Students' days",
    need: "The whole school has a break at the same time",
    say: ["lunch for everyone at 12", "recess", "assembly", "no lessons at this hour for anybody", "playtime", "block out lessons for all students and teachers", "closed on Wednesday afternoon"],
    how: "Mark the times when nobody has a lesson. They don't count as gaps.",
    care: "A lesson of two hours can't continue over a break. FET takes one constraint of this kind: if there is one already, change it.",
    answers: [{ type: "BreakTimes", label: "Set the breaks" }],
  },
  {
    id: "students-lunch",
    topic: "Students' days",
    need: "Classes need a free lunch hour, but not all at the same time",
    say: ["canteen in two sittings", "lunch in shifts", "alternative breaks", "students free at 12 or at 1", "not everyone can eat at once", "class eats at either hour"],
    how: "Give the hours when lunch can be and the most lessons in them: one fewer than the hours. Each class then has one of them free every day.",
    care: "The free hour counts as a gap, so let students have one gap a day (a rule of gaps per day, not zero a week).",
    answers: [
      { type: "StudentsMaxHoursDailyInInterval", halves: "StudentsMinRestingHoursBetweenMorningAndAfternoon", label: ALL_SETS, start: (m) => (isHalves(m) ? { MinRestingHours: 1 } : lunch(m)) },
      { type: "StudentsSetMaxHoursDailyInInterval", halves: "StudentsSetMinRestingHoursBetweenMorningAndAfternoon", label: ONE_SET, start: (m) => (isHalves(m) ? { MinRestingHours: 1 } : lunch(m)) },
    ],
    forum: [7006, 6960],
  },
  {
    id: "students-free-afternoon",
    topic: "Students' days",
    need: "A class should have some afternoons free, on any days",
    say: ["students stay in the afternoon on at most three days", "one free afternoon a week for each class", "finish early on some days", "limit late days for pupils"],
    how: "Give the hours of the afternoon, up to the end of the day, and on how many days a week the class may have lessons in them.",
    answers: [
      { type: "StudentsSetIntervalMaxDaysPerWeek", halves: "StudentsSetAfternoonIntervalMaxDaysPerWeek", label: ONE_SET, start: (m) => ({ IntervalStart: isHalves(m) ? 0 : middle(m), IntervalEnd: H(m), MaxDaysPerWeek: Math.max(1, realDays(m) - 1) }) },
      { type: "StudentsIntervalMaxDaysPerWeek", halves: "StudentsAfternoonIntervalMaxDaysPerWeek", label: ALL_SETS, start: (m) => ({ IntervalStart: isHalves(m) ? 0 : middle(m), IntervalEnd: H(m), MaxDaysPerWeek: Math.max(1, realDays(m) - 1) }) },
    ],
    forum: [7006],
  },
  {
    id: "students-days",
    topic: "Students' days",
    need: "Students should come in on only some days of the week",
    say: ["evening students two days a week", "a day at home", "free day for a class", "part time course on three days", "maximum days per week for students"],
    how: "Set the most days a week. FET chooses which days.",
    answers: [
      { type: "StudentsSetMaxDaysPerWeek", halves: "StudentsSetMaxRealDaysPerWeek", label: ONE_SET, start: (m) => ({ MaxDaysPerWeek: Math.max(1, realDays(m) - 1) }) },
      { type: "StudentsMaxDaysPerWeek", halves: "StudentsMaxRealDaysPerWeek", label: ALL_SETS, start: (m) => ({ MaxDaysPerWeek: Math.max(1, realDays(m) - 1) }) },
    ],
  },
  {
    id: "students-hard-subjects",
    topic: "Students' days",
    need: "Students shouldn't have several hard subjects in a row, or too many in a day",
    say: ["maths physics and chemistry not one after another", "difficult subjects spread out", "heavy subjects", "at most two theory lessons in a row", "alternate hard and easy lessons", "demanding lessons per day"],
    how: "Give the hard subjects' activities one activity tag, such as \"Hard\". Then set the most hours with that tag in a row, or in a day.",
    answers: [
      { type: "StudentsActivityTagMaxHoursContinuously", label: "In a row, all students", start: atMostHours("MaxHoursContinuously", 2) },
      { type: "StudentsActivityTagMaxHoursDaily", halves: "StudentsActivityTagMaxHoursDailyRealDays", label: "In a day, all students", start: atMostHours("MaxHoursDaily", 3) },
      { type: "StudentsSetActivityTagMaxHoursDaily", halves: "StudentsSetActivityTagMaxHoursDailyRealDays", label: "In a day, one class or several", start: atMostHours("MaxHoursDaily", 3) },
      { page: "data/tags", label: "Add the tag first" },
    ],
  },

  // ---- when lessons happen
  {
    id: "different-days",
    help: "min-days",
    topic: "When lessons happen",
    need: "A subject's lessons should be on different days",
    say: ["maths twice on the same day", "same subject two times in a day", "spread lessons over the week", "distribute a subject's hours", "uniform distribution in the week", "not three of the four periods on Monday", "too many hours of one subject on a day"],
    how: "Lessons added together as one split activity get this rule when you add them. For those that lack it, choose the subject's lessons for one class and set at least 1 day between them. \"Spread split lessons\" does it for every split activity at once.",
    care: "Choose the lessons of one class only, never a whole subject. At 95%, FET may still put two on one day now and then; at 100% never.",
    answers: [
      { type: "MinDaysBetweenActivities", label: "For chosen lessons", weight: 95, start: () => ({ MinDays: 1, ConsecutiveIfSameDay: true }) },
      { page: "data/time-constraints", label: "Go to \"Spread split lessons\"" },
    ],
    forum: [6696, 3593, 6945],
  },
  {
    id: "days-between",
    help: "min-days",
    topic: "When lessons happen",
    need: "There should be a day's rest between a subject's lessons",
    say: ["two lessons not on consecutive days", "Monday and Wednesday rather than Monday and Tuesday", "at least two days apart", "time for homework between lessons", "PE not on neighbouring days"],
    how: "Choose the subject's lessons for one class, and set at least 2 days between them. Two days apart means one day in between.",
    care: "Three lessons two days apart need a week of five days: Monday, Wednesday and Friday.",
    answers: [{ type: "MinDaysBetweenActivities", label: "Set it up", weight: 95, start: () => ({ MinDays: 2, ConsecutiveIfSameDay: true }) }],
    forum: [6737],
  },
  {
    id: "double-if-same-day",
    help: "min-days",
    topic: "When lessons happen",
    need: "If a class has a subject twice on one day, the two lessons should be together",
    say: ["split hours of the same teacher on the same day", "consecutive if on same day", "same class twice a day but not one after the other", "group the two hours", "no separated lessons of one subject"],
    how: "Choose the subject's lessons for one class, and leave \"Consecutive if same day\" on. At 0% FET doesn't try for different days, but two on one day are always together, and never more than two.",
    answers: [{ type: "MinDaysBetweenActivities", label: "Set it up", weight: 0, start: () => ({ MinDays: 1, ConsecutiveIfSameDay: true }) }],
    forum: [6945, 6307],
  },
  {
    id: "subject-morning",
    topic: "When lessons happen",
    need: "A subject should be taught in the morning",
    say: ["maths in the first hours", "difficult subjects early in the day", "PE only in the afternoon", "allowed times for a subject", "preferred hours for lessons", "gym lessons not in the first period", "subject never in the last period"],
    how: "Choose the subject and mark the times it may have. You can narrow it to one teacher, class or activity tag.",
    care: "Below 100%, FET treats it as a wish. All of a lesson's hours must fall in the marked times.",
    answers: [{ type: "ActivitiesPreferredTimeSlots", label: "Set it up", start: (m) => ({ Subject: m.subjects[0]?.name ?? "", Slots: mornings(m) }) }],
  },
  {
    id: "fixed-time",
    topic: "When lessons happen",
    need: "A lesson must be at one particular time",
    say: ["fix a lesson on Monday at 9", "lock an activity", "assembly on Friday first hour", "this class is always at 10", "set the day and hour of a lesson", "pin"],
    how: "Choose the activity, the day and the hour. Once you have a timetable, it is quicker to drag the lesson to its time in the Timetable page, which locks it there.",
    answers: [
      { type: "ActivityPreferredStartingTime", label: "Choose the day and hour", start: () => ({ PermanentlyLocked: true }) },
      { page: "view", label: "Go to the timetable" },
    ],
  },
  {
    id: "double-start",
    topic: "When lessons happen",
    need: "Double lessons should start only at certain hours",
    say: ["doubles must not run over the break", "two hour lessons start at 8 or 10", "blocks begin at first or third period", "long lessons not split by playtime", "double period starting times"],
    how: "Set the length to 2 and mark the hours at which a double lesson may start.",
    answers: [{ type: "ActivitiesPreferredStartingTimes", label: "Set it up", start: (m) => ({ Duration: 2, Slots: everyTime(m).filter((s) => s.hour % 2 === 0 && s.hour + 1 < H(m)) }) }],
    forum: [2607],
  },
  {
    id: "last-lesson",
    topic: "When lessons happen",
    need: "A lesson should be the last, or the first, of the class's day",
    say: ["optional subject at the end of the day", "PE as last lesson so pupils go home", "religion at the beginning or end", "elective at the edge of the day", "some students can leave early or come later", "subject at start or finish"],
    how: "Choose the subject, class or teacher whose lessons must come last, or first or last.",
    care: "A class has only one first and one last lesson a day, so count that there are enough days.",
    answers: [
      { type: "ActivitiesBeginOrEndStudentsDay", label: "First or last", start: (m) => ({ Subject: m.subjects[0]?.name ?? "" }) },
      { type: "ActivitiesEndStudentsDay", label: "Last", start: (m) => ({ Subject: m.subjects[0]?.name ?? "" }) },
      { type: "ActivitiesBeginStudentsDay", label: "First", start: (m) => ({ Subject: m.subjects[0]?.name ?? "" }) },
    ],
    forum: [6518, 6604],
  },
  {
    id: "not-always-last",
    topic: "When lessons happen",
    need: "A class shouldn't always have a subject at the worst hour",
    say: ["not always the last period", "share out the bad slots fairly", "at most one lesson a week in the last hour", "max three first hours in the week", "same teacher always gets Friday afternoon", "unpopular times", "distribute the last hours evenly among teachers"],
    how: "Choose the lessons, mark the hours nobody wants, and set how many of them these lessons may use in the week.",
    answers: [{ type: "ActivitiesOccupyMaxTimeSlotsFromSelection", label: "Set it up", start: (m) => ({ Slots: lastHour(m), MaxOccupiedTimeSlots: 1 }) }],
    forum: [6593, 6409],
  },
  {
    id: "last-then-first",
    topic: "When lessons happen",
    need: "A subject shouldn't be last on one day and first on the next",
    say: ["last lesson Monday then first lesson Tuesday", "no time for homework overnight", "minimum hours between lessons on different days", "end of one day and beginning of the following day"],
    how: "Choose the subject's lessons for one class, and give the two times that must not both be used: the last hour of one day and the first of the next.",
    care: "It takes one constraint for each pair of days.",
    answers: [{ type: "ActivitiesPairOfMutuallyExclusiveTimeSlots", label: "Set it up", start: (m) => ({ FirstSlot: { day: 0, hour: H(m) - 1 }, SecondSlot: { day: Math.min(1, m.days.length - 1), hour: 0 } }) }],
    forum: [6775],
  },
  {
    id: "max-at-once",
    topic: "When lessons happen",
    need: "Only so many lessons of a kind can happen at once",
    say: ["only two sets of tablets", "limited equipment", "at most three PE classes at the same time", "one laptop trolley", "maximum two duty activities in each period", "number of classes at the same time", "share the kit"],
    how: "Choose those lessons and the times, and set how many may happen at once.",
    care: "If the limit is a room, such as one lab, give the lessons that room instead: a room never has two lessons at once.",
    answers: [{ type: "ActivitiesMaxSimultaneousInSelectedTimeSlots", label: "Set it up", start: (m) => ({ Slots: everyTime(m), MaxSimultaneous: 2 }) }],
    forum: [6938],
  },
  {
    id: "teacher-same-class",
    topic: "When lessons happen",
    need: "A teacher shouldn't have the same class for too many hours in a day",
    say: ["teacher of two subjects in the same class", "italian and history four hours running with the same class", "maximum hours a teacher spends in a class", "same teacher all morning", "max hours of a teacher with a class per day"],
    how: "Give all the activities of that teacher in that class one activity tag, then set the most hours a day with that tag for the teacher.",
    answers: [
      { type: "TeacherActivityTagMaxHoursDaily", halves: "TeacherActivityTagMaxHoursDailyRealDays", label: "In a day", start: atMostHours("MaxHoursDaily", 2) },
      { type: "TeacherActivityTagMaxHoursContinuously", label: "In a row", start: atMostHours("MaxHoursContinuously", 2) },
      { page: "data/tags", label: "Add the tag first" },
    ],
    forum: [6862, 6773, 3593],
  },
  {
    id: "not-same-day",
    topic: "When lessons happen",
    need: "Two different subjects shouldn't be on the same day for a class",
    say: ["three subjects can't be on one day", "PE and swimming on separate days", "keep chemistry and physics on different days", "only one of these subjects a day", "two tests on one day"],
    how: "Give each subject's activities an activity tag of its own. Then choose those tags and set how many of them a class may have in a day: 1.",
    answers: [
      { type: "StudentsMaxActivityTagsPerDayFromSet", halves: "StudentsMaxActivityTagsPerRealDayFromSet", label: ALL_SETS, start: () => ({ MaxTags: 1 }) },
      { type: "StudentsSetMaxActivityTagsPerDayFromSet", halves: "StudentsSetMaxActivityTagsPerRealDayFromSet", label: ONE_SET, start: () => ({ MaxTags: 1 }) },
      { page: "data/tags", label: "Add the tags first" },
    ],
    forum: [4975, 5702],
  },
  {
    id: "must-cover-times",
    topic: "When lessons happen",
    need: "Some lessons must fill certain times, such as the class teacher taking the first hour",
    say: ["teacher must teach the first hour on some days", "obligatory hours", "class teacher has first period every day", "at least three lessons in the morning", "teacher must work on Friday", "these hours must be used"],
    how: "Choose the lessons, such as all those of the class teacher with the class. Mark the times, and set how many of them these lessons must fill.",
    care: "Choose enough lessons to fill them: FET can't use a lesson you didn't choose.",
    answers: [{ type: "ActivitiesOccupyMinTimeSlotsFromSelection", label: "Set it up", start: (m) => ({ Slots: between(allDays(m), 0, 1), MinOccupiedTimeSlots: Math.min(2, m.days.length) }) }],
    forum: [6502, 6233],
  },
  {
    id: "every-other-week",
    help: "two-weeks",
    topic: "When lessons happen",
    need: "A lesson is taught only every other week",
    say: ["week A and week B", "fortnightly lesson", "odd and even weeks", "A/B timetable", "two week rotation", "alternate weeks"],
    how: "FET plans one week that repeats. For two different weeks, double the days (Monday A to Friday B). For a pair of lessons that take turns, add them as one activity with both subjects in its name.",
    cannot: true,
    care: "With ten days, days between lessons and most days a week are counted over the two weeks together.",
    answers: [{ page: "data/time", label: "Go to days and hours" }],
    forum: [6047, 6635],
  },

  // ---- lessons that belong together
  {
    id: "same-time",
    topic: "Lessons that belong together",
    need: "Some lessons must be at the same time",
    say: ["electives in parallel", "option blocks", "language groups at the same hour", "bands", "setting across classes", "optional subjects simultaneously", "classes taught together in groups"],
    how: "Choose the lessons that must start at the same time.",
    care: "They need different teachers, students and rooms. If each option has several lessons a week, make one constraint for the first lessons, one for the second, and so on. Then remove days between lessons that this makes redundant (\"Remove redundant\" in the time constraints).",
    answers: [{ type: "ActivitiesSameStartingTime", label: "Set it up" }],
  },
  {
    id: "never-same-time",
    topic: "Lessons that belong together",
    need: "Some lessons must never overlap or be at the same time",
    say: ["exams that clash", "pupils from both classes attend", "lessons shouldn't overlap", "avoid parallel lessons", "same person needed in both", "keep two lessons from colliding"],
    how: "Choose the lessons. FET keeps them from overlapping. Lessons that share a teacher or students never overlap anyway.",
    answers: [
      { type: "ActivitiesNotOverlapping", label: "For chosen lessons" },
      { type: "ActivityTagsNotOverlapping", label: "For all lessons with some tags" },
    ],
  },
  {
    id: "one-after-other",
    topic: "Lessons that belong together",
    need: "One lesson must follow straight after another",
    say: ["theory then practice immediately", "lab right after the lecture", "two activities back to back", "two different subjects joined as a block", "grouped", "consecutive lessons without a gap"],
    how: "Choose the two lessons. \"In this order\" puts the second right after the first; \"in any order\" only keeps them together.",
    answers: [
      { type: "TwoActivitiesConsecutive", label: "In this order" },
      { type: "TwoActivitiesGrouped", label: "In any order" },
      { type: "ThreeActivitiesGrouped", label: "Three, in any order" },
    ],
    forum: [6918],
  },
  {
    id: "before",
    topic: "Lessons that belong together",
    need: "One lesson must come before another in the week",
    say: ["lecture before seminar", "theory earlier in the week than practice", "keep lessons in a certain order", "practical after the lesson", "first this then that"],
    how: "Choose the lesson that comes first and the one that comes later. There can be any time between them.",
    answers: [
      { type: "TwoActivitiesOrdered", label: "In the whole week" },
      { type: "TwoActivitiesOrderedIfSameDay", label: "Only if they are on the same day" },
    ],
    forum: [6831],
  },
  {
    id: "same-day",
    topic: "Lessons that belong together",
    need: "Some lessons must be on the same day",
    say: ["three activities on one day in any order", "visiting teacher's lessons all on one day", "same day not necessarily together", "keep both on the same day"],
    how: "Choose the lessons. FET puts them on one day, at any hours.",
    care: "If a rule keeps them at least a day apart, remove it first.",
    answers: [{ type: "ActivitiesSameStartingDay", label: "Set it up" }],
    forum: [6492],
  },
  {
    id: "on-few-days",
    topic: "Lessons that belong together",
    need: "A group of lessons should be on only a few days",
    say: ["all lessons at the far building on two days", "a teacher's lessons with one class on two days only", "series of activities max number of days", "keep the workshop lessons to one or two days"],
    how: "Choose the lessons. Each day is filled in as one set of times, and the lessons may use at most that many sets.",
    care: "To have them all on one day, set the number to 1.",
    answers: [{ type: "ActivitiesOccupyMaxSetsOfTimeSlotsFromSelection", label: "Set it up", start: (m) => ({ MaxOccupiedSets: 2, SlotSets: Array.from({ length: realDays(m) }, (_, d) => between(realDay(m, d), 0, H(m))) }) }],
    forum: [6629, 6614],
  },
  {
    id: "gap-between-lessons",
    topic: "Lessons that belong together",
    need: "Two lessons on the same day should have a pause between them",
    say: ["two activities must not be consecutive", "time to change clothes or travel between lessons", "not directly after each other", "at least one hour between two lessons", "separate the two sessions on one day"],
    how: "Choose the lessons and the fewest hours between them. It only matters when they are on the same day.",
    answers: [{ type: "MinGapsBetweenActivities", label: "Set it up", start: () => ({ MinGaps: 1 }) }],
    forum: [6587],
  },
  {
    id: "not-after",
    topic: "Lessons that belong together",
    need: "A subject shouldn't come right after another, such as maths after PE",
    say: ["no swimming straight after lunch", "exam subject not after sport", "music next to PE", "order of subjects in a day", "avoid one kind of lesson following another"],
    how: "Give each of the two kinds of lesson an activity tag. Then set at least one hour between the first tag and the second.",
    care: "It applies in that order only. For both orders, add it twice, the other way round.",
    answers: [
      { type: "StudentsMinGapsBetweenOrderedPairOfActivityTags", halves: "StudentsMinGapsBetweenOrderedPairOfActivityTagsPerRealDay", label: ALL_SETS, start: (m) => ({ MinGaps: 1, SecondActivityTag: m.activityTags[1]?.name ?? m.activityTags[0]?.name ?? "" }) },
      { type: "StudentsSetMinGapsBetweenOrderedPairOfActivityTags", halves: "StudentsSetMinGapsBetweenOrderedPairOfActivityTagsPerRealDay", label: ONE_SET, start: (m) => ({ MinGaps: 1, SecondActivityTag: m.activityTags[1]?.name ?? m.activityTags[0]?.name ?? "" }) },
      { page: "data/tags", label: "Add the tags first" },
    ],
    forum: [7033],
  },
  {
    id: "either-rule",
    topic: "Lessons that belong together",
    need: "Either this rule or that rule should hold",
    say: ["one constraint or another", "if this then that", "alternative constraints", "conditional rule", "constraint group with OR"],
    how: "FET keeps every rule it is given and can't choose between two. If both are about times one teacher or class may use, \"a day off on one of two days\" often says the same thing.",
    cannot: true,
    answers: [{ type: "TeacherPairOfMutuallyExclusiveSetsOfTimeSlots", label: "Two sets of times, not both" }],
    forum: [6872],
  },

  // ---- rooms and buildings
  {
    id: "teacher-room",
    help: "home-room",
    topic: "Rooms and buildings",
    need: "A teacher has their own room",
    say: ["home room for a teacher", "teacher always in room 12", "teachers keep the same classroom", "assign rooms to teachers"],
    how: "Choose the teacher and the room.",
    care: "A room set for the subject or the lesson itself goes first; the teacher's room is used when there is none.",
    answers: [
      { type: "TeacherHomeRoom", label: "One room" },
      { type: "TeacherHomeRooms", label: "One of several rooms" },
    ],
    forum: [7035],
  },
  {
    id: "class-room",
    help: "home-room",
    topic: "Rooms and buildings",
    need: "A class has its own room",
    say: ["home room for students", "class stays in its classroom", "each class in one room", "pupils don't move, teachers do", "form room"],
    how: "Choose the class and its room.",
    care: "A room set for the subject or the lesson itself, such as a lab, goes first. It isn't used for lessons with several students sets.",
    answers: [
      { type: "StudentsSetHomeRoom", label: "One room" },
      { type: "StudentsSetHomeRooms", label: "One of several rooms" },
    ],
    forum: [7035],
  },
  {
    id: "subject-room",
    topic: "Rooms and buildings",
    need: "A subject needs a special room, such as a lab or the gym",
    say: ["science in a laboratory", "computer room for IT", "PE in the sports hall", "music room", "one of the three labs", "limited labs"],
    how: "Choose the subject and the rooms it may use. FET gives each lesson one that is free.",
    care: "If only some of the subject's lessons need it, give those an activity tag and use the rule with a tag.",
    answers: [
      { type: "SubjectPreferredRooms", label: "One of several rooms" },
      { type: "SubjectPreferredRoom", label: "One room" },
      { type: "SubjectActivityTagPreferredRooms", label: "Only lessons with a tag" },
      { type: "ActivityTagPreferredRooms", label: "Any subject, by tag" },
    ],
  },
  {
    id: "lesson-room",
    topic: "Rooms and buildings",
    need: "One lesson must be in a particular room",
    say: ["put this activity in room 5", "fix the room of a lesson", "lock room", "choose a room for one activity"],
    how: "Choose the activity and its room, or several rooms that would do.",
    answers: [
      { type: "ActivityPreferredRoom", label: "One room" },
      { type: "ActivityPreferredRooms", label: "One of several rooms" },
    ],
  },
  {
    id: "room-closed",
    topic: "Rooms and buildings",
    need: "A room can't be used at certain times",
    say: ["room not available", "gym rented out in the evening", "hall booked on Tuesday", "lab closed for cleaning", "another school uses the pool", "room is only ours on two days"],
    how: "Choose the room and mark the times when it is closed.",
    answers: [{ type: "RoomNotAvailableTimes", label: "Set it up" }],
  },
  {
    id: "teacher-room-times",
    topic: "Rooms and buildings",
    need: "A teacher should have a certain room only at certain times",
    say: ["preferred room for a teacher in a time interval", "teacher can't use room at some hours", "room for a teacher on Mondays"],
    how: "FET can say when a teacher may not use a room, not when they must. Give the teacher several home rooms, then mark for each when it isn't theirs.",
    answers: [
      { type: "TeacherRoomNotAvailableTimes", label: "When a room isn't theirs" },
      { type: "TeacherHomeRooms", label: "Their rooms" },
    ],
    forum: [6660],
  },
  {
    id: "fewer-room-changes",
    topic: "Rooms and buildings",
    need: "Teachers or students shouldn't change rooms too often",
    say: ["teacher carrying everything between rooms", "stay in the same room", "less movement of students between rooms", "minimise moving between classrooms", "max room changes per day", "walking around the school"],
    how: "Set the most room changes a day.",
    care: "It needs lessons that can use several rooms. With one fixed room each there is nothing to choose.",
    answers: [
      { type: "TeachersMaxRoomChangesPerDay", halves: "TeachersMaxRoomChangesPerRealDay", label: ALL_TEACHERS, start: () => ({ MaxRoomChangesPerDay: 2 }) },
      { type: "TeacherMaxRoomChangesPerDay", halves: "TeacherMaxRoomChangesPerRealDay", label: ONE_TEACHER, start: () => ({ MaxRoomChangesPerDay: 2 }) },
      { type: "StudentsMaxRoomChangesPerDay", halves: "StudentsMaxRoomChangesPerRealDay", label: ALL_SETS, start: () => ({ MaxRoomChangesPerDay: 2 }) },
    ],
    forum: [4232],
  },
  {
    id: "travel",
    topic: "Rooms and buildings",
    need: "People need time to travel between buildings",
    say: ["two sites", "teacher at school A then school B straight away", "campus change", "walk to the other building", "different locations", "one hour to travel between schools"],
    how: "Put each room in its building, then set the fewest free hours when someone changes building.",
    care: "Only lessons with a room count, so every room must belong to a building. The travelling hour is a gap in their timetable.",
    answers: [
      { type: "TeachersMinGapsBetweenBuildingChanges", label: ALL_TEACHERS, start: () => ({ MinGapsBetweenBuildingChanges: 1 }) },
      { type: "StudentsMinGapsBetweenBuildingChanges", label: ALL_SETS, start: () => ({ MinGapsBetweenBuildingChanges: 1 }) },
      { page: "data/rooms", label: "Go to rooms and buildings" },
    ],
    forum: [7035, 5523],
  },
  {
    id: "one-building-a-day",
    topic: "Rooms and buildings",
    need: "A teacher should stay in one building each day",
    say: ["no change of site during the day", "one school per day", "max building changes", "not both campuses on the same day", "avoid commuting between sites"],
    how: "Set the most building changes a day to 0.",
    care: "Only lessons with a room count, so every room must belong to a building.",
    answers: [
      { type: "TeachersMaxBuildingChangesPerDay", halves: "TeachersMaxBuildingChangesPerRealDay", label: ALL_TEACHERS, start: () => ({ MaxBuildingChangesPerDay: 0 }) },
      { type: "TeacherMaxBuildingChangesPerDay", halves: "TeacherMaxBuildingChangesPerRealDay", label: ONE_TEACHER, start: () => ({ MaxBuildingChangesPerDay: 0 }) },
      { type: "StudentsMaxBuildingChangesPerDay", halves: "StudentsMaxBuildingChangesPerRealDay", label: ALL_SETS, start: () => ({ MaxBuildingChangesPerDay: 0 }) },
    ],
    forum: [6614],
  },
  {
    id: "two-rooms",
    help: "two-rooms",
    topic: "Rooms and buildings",
    need: "A lesson needs two rooms at the same time",
    say: ["one activity two teachers two classrooms", "class split between two rooms", "book both halls together", "virtual room", "several rooms for one lesson"],
    how: "Add a room and make it virtual, with one set of real rooms for each room needed. Then give the lesson that virtual room.",
    answers: [
      { page: "data/rooms", label: "Go to rooms and buildings" },
      { type: "ActivityPreferredRoom", label: "Then give the lesson the room" },
    ],
    forum: [6933, 7037],
  },
  {
    id: "shared-gym",
    help: "rooms-shared",
    topic: "Rooms and buildings",
    need: "Two classes can use the same room at once, such as a big gym",
    say: ["sports hall fits three classes", "share the gym", "divided hall", "more than one lesson in a room", "room with several courts", "multi capacity gym"],
    how: "A room in FET holds one lesson at a time. Add the gym as two rooms, such as Gym A and Gym B, and let the subject use either.",
    answers: [
      { page: "data/rooms", label: "Go to rooms and buildings" },
      { type: "SubjectPreferredRooms", label: "Then give the subject both" },
    ],
    forum: [6765],
  },
  {
    id: "same-room-double",
    topic: "Rooms and buildings",
    need: "Lessons that follow each other should stay in the same room",
    say: ["double lesson in one room", "same room for both hours", "don't change room between consecutive lessons", "keep the class in place for two periods"],
    how: "Choose the lessons. When two of them follow each other, FET gives them the same room.",
    answers: [
      { type: "ActivitiesSameRoomIfConsecutive", label: "If one follows another" },
      { type: "ActivitiesOccupyMaxDifferentRooms", label: "Always the same room", start: () => ({ MaxDifferentRooms: 1 }) },
    ],
  },
  {
    id: "students-at-once",
    topic: "Rooms and buildings",
    need: "Only so many students can be somewhere at once",
    say: ["canteen has 120 seats", "too many pupils in the playground", "maximum number of students at the same time", "fire regulations limit", "capacity of the building"],
    how: "Choose the lessons that happen there and the times, and set the most students in all of them together.",
    care: "It uses the number of students of each class, so fill those in first. FET marks this rule as possibly very slow. A single room's capacity is always respected without a rule.",
    answers: [{ type: "ActivitiesMaxTotalNumberOfStudentsInSelectedTimeSlots", label: "Set it up", start: (m) => ({ Slots: everyTime(m), MaxNumberOfStudents: 100 }) }],
    forum: [6687, 6645],
  },
];

/** The constraint to use in this timetable's mode, or null if FET has none there. */
export function typeIn(r: Rule, mode: string): string | null {
  return mode === "Mornings_Afternoons" && r.halves !== undefined ? r.halves : r.type;
}

/** A need's answers that this timetable's mode has. */
export function answersIn(n: Need, mode: string): Answer[] {
  return n.answers.filter((a) => (isRule(a) ? typeIn(a, mode) !== null : true));
}

/** The needs that have an answer in this timetable's mode. */
export function needsIn(mode: string): Need[] {
  return NEEDS.filter((n) => answersIn(n, mode).length > 0);
}

export const forumLink = (topic: number) => `https://lalescu.ro/liviu/fet/forum/index.php?topic=${topic}.0`;
