/**
 * First-login onboarding and the guided walkthrough (Troy, 22 Dec 2026).
 *
 * Pure: the steps, which of them apply, and the set-up list. The screens are in
 * components/onboarding/.
 *
 * Where a teacher is with it is `settings.onboarding`, stored whole with the
 * other settings (teacher_workspaces.data), so it follows them to any device
 * with no migration. Only an account created after this shipped starts with
 * "new" (firstWorkspace in app/api/workspace/route.ts). An account with no
 * value is an existing teacher, who is offered the walkthrough and never sent
 * through it.
 */
import { preparationGaps } from "./teacher-workflow";
import type { Workspace } from "./teacher-types";

export type OnboardingStatus = "new" | "started" | "skipped" | "done";
export type Onboarding = NonNullable<Workspace["settings"]["onboarding"]>;

export function withOnboarding(w: Workspace, status: OnboardingStatus, now: Date = new Date()): Workspace {
  return {
    ...w,
    settings: { ...w.settings, onboarding: { ...w.settings.onboarding, status, at: now.toISOString() } },
  };
}

/** Shown around again: in the sample class, where there are tests to open. The
 * class they came from is kept on the account, so a closed tab still leads back. */
export function restartWalkthrough(w: Workspace, now: Date = new Date()): Workspace {
  const sample = w.classes.find((c) => c.demo);
  const next = withOnboarding(w, "started", now);
  if (!sample || sample.id === w.activeClassId) return next;
  return { ...next, activeClassId: sample.id, settings: { ...next.settings, onboarding: { ...next.settings.onboarding!, home: w.activeClassId } } };
}

/** The first class the teacher made themselves, or null while there is only the sample. */
export function ownClass(w: Pick<Workspace, "classes">) {
  return w.classes.find((c) => !c.demo) ?? null;
}

/**
 * Onboarding is over: finished, or skipped at any point. A new teacher standing
 * in the sample class is moved to their own, so their first real work never
 * lands among the made-up students: back to the class they started it
 * from, or their first. A teacher from before all this, with nothing recorded,
 * keeps the class they are in and is not handed a set-up list they never asked
 * for.
 */
export function endOnboarding(w: Workspace, status: "skipped" | "done", now: Date = new Date()): Workspace {
  if (!w.settings.onboarding) {
    const next = withOnboarding(w, status, now);
    return { ...next, settings: { ...next.settings, onboarding: { ...next.settings.onboarding!, hideSteps: true } } };
  }
  const active = w.classes.find((c) => c.id === w.activeClassId);
  const { home, ...kept } = w.settings.onboarding;
  const own = w.classes.find((c) => c.id === home && !c.demo) ?? ownClass(w);
  const settings = { ...w.settings, onboarding: kept };
  return withOnboarding({ ...w, settings, activeClassId: active?.demo && own ? own.id : w.activeClassId }, status, now);
}

/* ------------------------------------------------------------ the set-up list */

export type SetupItem = { id: "class" | "students" | "assessment" | "key" | "work"; label: string; help: string; done: boolean; href: string };

/** The five things that take a new teacher to their first graded test, read
 * from their own classes. The sample class and its tests never count. */
export function setupItems(w: Workspace): SetupItem[] {
  const own = new Set(w.classes.filter((c) => !c.demo).map((c) => c.id));
  const tests = w.assessments.filter((a) => a.source !== "sample" && [a.classId, ...(a.classIds ?? [])].some((id) => own.has(id)));
  const keyed = tests.filter((a) => a.rubric || preparationGaps(a).keyConfirmed);
  const latest = keyed[0] ?? tests[0];
  const open = (tab: string) => (latest ? "/assessments?id=" + encodeURIComponent(latest.id) + "&tab=" + tab : "/scan");
  return [
    { id: "class", label: "Make your first class", help: "One for each period or group.", done: own.size > 0, href: "/classes" },
    { id: "students", label: "Add your students", help: "Photograph a printed roster, upload a list, or type the names.", done: w.students.some((s) => own.has(s.classId)), href: "/students" },
    { id: "assessment", label: "Add a test", help: "Choose the standards, then upload the blank test.", done: tests.length > 0, href: "/scan" },
    { id: "key", label: "Confirm the answer key", help: "Grading waits until you say the key is right.", done: keyed.length > 0, href: open("key") },
    { id: "work", label: "Grade your first class set", help: "Photograph the stack, match the names, check the answers.", done: tests.some((a) => a.responses.some((r) => r.verified)), href: open("responses") },
  ];
}

/** Whether Overview shows the set-up list: a new teacher, until it is finished or put away. */
export function showsSetup(w: Workspace): boolean {
  const o = w.settings.onboarding;
  return !!o && !o.hideSteps && setupItems(w).some((i) => !i.done);
}

/* ------------------------------------------------------------ the walkthrough */

export type TourContext = {
  /** The open class is the made-up one, so its tests can be opened freely. */
  sample: boolean;
  phone: boolean;
  students: number;
  /** The class has a sample test that is ready to open. */
  test: boolean;
};

export type TourStep = {
  id: string;
  /** The part of the app, shown above the title. */
  part: string;
  title: string;
  text: string;
  /** What is lit, as the element's data-tour. Absent: a card on its own. */
  target?: string;
  /** What to do, on a step the teacher answers by tapping the lit thing. */
  tap?: string;
  /** The screen the target is on. Absent: it is on every screen. */
  path?: string;
  /** The target is in the menu, which is a drawer on a phone. */
  menu?: boolean;
  /** Passed over quietly when its target is not on the screen. */
  optional?: boolean;
  /** Whether a test has to be open, or the list of them showing. */
  test?: "open" | "list";
  when?: (c: TourContext) => boolean;
};

const inSample = (c: TourContext) => c.sample && c.test;

/**
 * In the order a teacher works: class, test, key, student work, lesson, report.
 *
 * Nothing here may use a credit or change a class. Only the lit thing can be
 * tapped, and a test is opened only in the sample class: opening one of the
 * teacher's own can start an AI read (an unread document, an unchecked key).
 */
export const TOUR_STEPS: TourStep[] = [
  { id: "start", part: "Overview", path: "/app", target: "start-work", title: "Start here each day", text: "Overview is your home screen. Start a new test here, or go back to student work that is waiting for you." },
  { id: "class", part: "Overview", target: "class-switch", title: "The class you’re in", text: "Everything on screen belongs to the class named here. Change classes here at any time." },
  { id: "credits", part: "Overview", target: "credits", optional: true, title: "Your credits", text: "This is what you have left. Tap it any time to see your plan. Each page the app reads for you uses a credit, and so does writing a lesson plan. Looking around, reviewing and printing are free, and so is this walkthrough." },
  { id: "menu", part: "Overview", target: "menu", when: (c) => c.phone, title: "Your menu", text: "Every part of the app is in here.", tap: "Tap the menu button" },

  { id: "go-classes", part: "Classes", target: "nav-classes", menu: true, title: "Classes", text: "Your rosters live here, along with how each student is doing.", tap: "Tap Classes" },
  { id: "class-card", part: "Classes", path: "/classes", target: "class-card", title: "One card for each class", text: "Make one for each period or group. Each keeps its own students, tests and lesson plans.", },
  { id: "go-roster", part: "Classes", path: "/classes", target: "open-roster", title: "Look inside a class", text: "This opens the class list.", tap: "Tap View roster" },
  { id: "add-students", part: "Classes", path: "/students", target: "add-students", title: "Adding students", text: "Photograph a printed roster, upload a list, or type the names. You check the names before they are saved." },
  { id: "student", part: "Classes", path: "/students", target: "student-card", optional: true, when: (c) => c.students > 0, title: "One student", text: "Each student’s card shows how they’re doing on the standards you’ve tested. Open a card later to see their history and your notes." },
  { id: "views", part: "Classes", path: "/students", target: "student-views", optional: true, title: "The class as a whole", text: "Mastery levels sorts the class into four levels. Shared skill gaps shows who needs help with the same standard." },

  { id: "go-scan", part: "New assessment", target: "nav-scan", menu: true, title: "Adding a test", text: "When you have a test to grade, begin here.", tap: "Tap New assessment" },
  { id: "scan-steps", part: "New assessment", path: "/scan", target: "scan-steps", title: "Two steps", text: "First choose the standards the test measures. Then upload or photograph the blank test, and the app reads the questions for you." },
  { id: "scan-standards", part: "New assessment", path: "/scan", target: "scan-standards", optional: true, title: "Choosing standards", text: "Tick the standards you’re teaching. They are what turns a score into something you can teach from." },

  { id: "go-library", part: "Grading", target: "nav-library", menu: true, title: "Your tests", text: "Tests you’ve set up are kept in the Assessment Library, ready to use again with another class.", tap: "Tap Assessment Library" },
  { id: "go-tests", part: "Grading", path: "/library", target: "all-assessments", title: "Every test", text: "This lists every test in the class, including any you haven’t finished setting up.", tap: "Tap All assessments" },
  { id: "go-test", part: "Grading", path: "/assessments", target: "open-test", test: "list", when: inSample, title: "Open a sample test", text: "These students and their answers are made up, so there’s nothing here you can spoil.", tap: "Tap this test" },
  { id: "test-tabs", part: "Grading", path: "/assessments", target: "test-tabs", test: "open", when: inSample, title: "Inside a test", text: "The tabs run in order: check the questions, confirm the answer key, then add student work." },
  { id: "go-key", part: "Grading", path: "/assessments", target: "tab-key", test: "open", when: inSample, title: "The answer key", text: "The app grades against your key and nothing else. It won’t start until you confirm the key.", tap: "Tap Answer key" },
  { id: "go-work", part: "Grading", path: "/assessments", target: "tab-work", test: "open", when: inSample, title: "Student work", text: "Next is where you add your students’ papers.", tap: "Tap Student work" },
  { id: "work-steps", part: "Grading", path: "/assessments", target: "work-steps", optional: true, test: "open", when: inSample, title: "Scan, match, grade", text: "Photograph the stack of papers. The app reads the name on each one, and you check the matches. Then you go through the answers and have the last word on every grade." },

  { id: "go-lessons", part: "Lesson Planning", target: "nav-lessons", menu: true, title: "What to teach next", text: "Once a test is graded, this is where the results become a lesson.", tap: "Tap Lesson Planning" },
  { id: "grid", part: "Lesson Planning", path: "/lessons", target: "super-grid", title: "The class at a glance", text: "Each row is a group of standards. The columns go from simple recall to deeper thinking. Red needs reteaching, and blue is ready for more." },
  { id: "plan", part: "Lesson Planning", path: "/lessons", target: "lesson-choices", title: "Make a lesson", text: "Reteach the skill the class missed most, or plan the next unit around the gaps. You can edit the plan before you teach it." },

  { id: "go-reports", part: "Student Reports", target: "nav-reports", menu: true, title: "Reports for families", text: "For conferences and IEP meetings.", tap: "Tap Student Reports" },
  { id: "report", part: "Student Reports", path: "/reports", target: "report-picker", optional: true, when: (c) => c.students > 0, title: "Pick a student and print", text: "Each report holds only that student’s results, so it’s safe to hand to their family." },

  { id: "go-guide", part: "Help", target: "nav-guide", menu: true, title: "When you need a reminder", text: "The written guide is here.", tap: "Tap How to use" },
  { id: "replay", part: "Help", path: "/guide", target: "walkthrough-replay", title: "Take this again", text: "Start the whole walkthrough over from here, or go straight to one part of it." },
  { id: "finish", part: "All done", title: "You’ve seen the whole app", text: "We’ll take you back to Overview to get started. Support is at the bottom of the menu if you get stuck." },
];

/** The parts, in order, with the step each begins on. */
export const TOUR_PARTS = TOUR_STEPS.reduce<{ part: string; first: string }[]>((parts, s) => {
  if (!parts.some((p) => p.part === s.part)) parts.push({ part: s.part, first: s.id });
  return parts;
}, []);

/** The steps for this screen and class, or just one part of them. */
export function stepsFor(c: TourContext, part?: string): TourStep[] {
  return TOUR_STEPS.filter((s) => (!s.when || s.when(c)) && (!part || s.part === part));
}

/** The step to show for a remembered id: itself, or the next one that still
 * applies (the teacher turned the phone round, or changed class). */
export function resolveStep(steps: TourStep[], id: string): TourStep {
  const from = Math.max(0, TOUR_STEPS.findIndex((s) => s.id === id));
  const after = new Set(TOUR_STEPS.slice(from).map((s) => s.id));
  return steps.find((s) => after.has(s.id)) ?? steps[steps.length - 1];
}
