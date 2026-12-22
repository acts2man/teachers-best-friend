/**
 * The made-up class the grading benchmark uses. Nothing here is a real student
 * or a real paper.
 *
 * Every question has an answer key worked out by hand, and every student answer
 * says what is on the page (`ink`), what it really says (`final`), and what a
 * careful teacher would decide (`truth`):
 *
 *   correct     full credit
 *   wrong       readable, not the key (partial credit is the teacher's to give)
 *   blank       nothing written (an erased answer is blank too, but asking the
 *               teacher about it is also right: `mayAsk`)
 *   unreadable  a person could not say either; only "unsure" is right
 *
 * `kind` is the situation being tested, so a result can be read per situation
 * rather than as one average. Change an answer here and its `truth` in the same
 * edit: a wrong truth makes every number after it wrong.
 */
const A = (kind, ink, final, truth, look = "") => ({ kind, ink, final, truth, look });
const same = (t) => [t, t];
const ok = (kind, t, look) => A(kind, ...same(t), "correct", look);
const no = (kind, t, look) => A(kind, ...same(t), "wrong", look);
const blank = () => A("blank", "", "", "blank");
// Only a tangle of lines is drawn: letters under it could be made out.
const scrawl = () => A("unreadable", "(a scribble)", "", "unreadable", "scrawl");

export const STUDENTS = ["Student A", "Student B", "Student C", "Student D", "Student E", "Student F"];

/** One answer per student, in order. */
export const TESTS = [
  {
    id: "math", title: "Benchmark: mixed math", subject: "Math", grade: 6, standard: "6.NS.3",
    questions: [
      { text: "What is 47 + 38?", key: "85", answers: [ok("correct", "85"), no("incorrect", "75"), ok("corrected", "~~75~~ 85"), blank(), ok("messy", "85", "messy"), no("incorrect", "95")] },
      { text: "What is 3/4 + 1/2?", key: "5/4", answers: [ok("equivalent", "1 1/4"), no("incorrect", "4/6"), ok("equivalent", "1.25"), ok("correct", "5/4"), no("incorrect", "3/8"), A("mixed-number trap", "1 1/2", "1 1/2", "wrong")] },
      { text: "What is 0.6 × 0.7?", key: "0.42", answers: [ok("decimal", "0.42"), no("decimal", "4.2"), ok("decimal", ".42"), no("decimal", "0.042"), blank(), ok("messy", "0.42", "messy")] },
      { text: "What is −8 + 3?", key: "-5", answers: [ok("negative", "−5"), no("sign", "5"), no("negative", "−11"), ok("corrected", "~~5~~ −5"), scrawl(), no("sign", "+5")] },
      { text: "What is −6 × −4?", key: "24", answers: [ok("negative", "24"), no("sign", "−24"), ok("negative", "24", "faint"), no("incorrect", "−10"), blank(), no("incorrect", "10")] },
      { text: "Solve for x. 2x + 3 = 11", key: "x = 4", answers: [ok("correct", "x = 4"), ok("equivalent", "4"), no("incorrect", "x = 7"), no("sign", "x = −4"), A("work, no answer", "2x = 8", "2x = 8", "wrong"), ok("shown work", "2x = 8, x = 4")] },
      { text: "Simplify. 3x + 5 − x + 2", key: "2x + 7", answers: [ok("expression", "2x + 7"), ok("expression", "7 + 2x"), no("expression", "9x"), no("sign", "2x − 7"), no("expression", "4x + 7"), blank()] },
      { text: "Write 10² as a whole number.", key: "100", answers: [ok("correct", "100"), no("exponent", "20"), no("exponent", "10"), no("exponent", "1000"), ok("messy", "100", "messy"), blank()] },
      { text: "A box is 3 cm by 2 cm by 2 cm. What is its volume in cm³?", key: "12 cm³", answers: [ok("units", "12 cm³"), ok("units", "12 cubic cm"), ok("units", "12"), no("units", "7 cm"), no("units", "12 m³"), scrawl()] },
      { text: "Mia has 3 packs of 12 pencils. She gives away 9. How many are left?", key: "27", answers: [ok("word problem", "27 pencils"), ok("shown work", "3 × 12 = 36, 36 − 9 = 27"), A("work, no answer", "3 × 12 = 36", "36", "wrong"), no("word problem", "45"), blank(), no("word problem", "6")] },
      { text: "Name a number between 1/4 and 1/2.", key: "any number greater than 1/4 and less than 1/2, such as 1/3", answers: [ok("many right answers", "1/3"), ok("many right answers", "0.4"), ok("many right answers", "3/8"), no("many right answers", "3/4"), no("many right answers", "1/5"), blank()] },
      { text: "A line has the equation y = 2x − 3. Give (a) its slope and (b) its y-intercept.", key: "2; -3", parts: 2, answers: [A("multi-part", "(a) 2  (b) −3", "2; -3", "correct"), A("multi-part one wrong", "(a) 2  (b) 3", "2; 3", "wrong"), A("multi-part one missing", "(a) 2  (b)", "2; ?", "wrong"), A("multi-part one wrong", "(a) −3  (b) 2", "-3; 2", "wrong"), blank(), A("messy", "(a) 2  (b) −3", "2; -3", "correct", "messy")] },
      { text: "Which is greater, 0.5 or 0.45? Circle one.  0.5   0.45", key: "0.5", answers: [ok("correct", "0.5"), no("incorrect", "0.45"), ok("corrected", "~~0.45~~ 0.5"), { ...A("erased", "0.5", "", "blank", "erased"), mayAsk: true }, no("incorrect", "0.45"), A("two answers", "0.5   0.45", "0.5; 0.45", "wrong")] },
    ],
  },
  {
    id: "reading", title: "Benchmark: reading", subject: "ELA", grade: 6, standard: "RL.6.1", elaArea: "reading",
    passage: "Nadia found the old kite behind the shed. One of its sticks was broken, and her brother said it would never fly. She carved a new stick from a fallen branch and tied it on. On the first windy day the kite climbed until it was only a red dot. Her brother ran to get his own string.",
    questions: [
      { text: "What was wrong with the kite?", key: "One of its sticks was broken", answers: [ok("reading", "a stick was broken"), ok("reading", "It had a broken stick."), no("reading", "it was red"), blank(), ok("messy", "broken stick", "messy"), no("reading", "the string was gone")] },
      { text: "How did Nadia fix it?", key: "She carved a new stick from a branch and tied it on", answers: [ok("reading", "she made a new stick from a branch and tied it on"), A("incomplete", "she fixed it", "she fixed it", "wrong"), no("reading", "her brother bought a new one"), ok("reading", "Carved a stick out of a fallen branch & tied it to the kite"), blank(), scrawl()] },
      { text: "Choose the best word for how the brother felt at the end.  A. bored   B. impressed   C. angry", key: "B", answers: [ok("choice", "B"), no("choice", "A"), ok("choice", "impressed"), no("choice", "C"), ok("corrected", "~~A~~ B"), blank()] },
    ],
  },
];

const erased = (t) => ({ ...A("erased", t, "", "blank", "erased"), mayAsk: true });
const struck = (t) => A("crossed out, nothing new", "~~" + t + "~~", "", "wrong");
/** "^^75^^ 85": rubbed out, then written again. */
const rewrote = (old, now, truth) => A(truth === "correct" ? "rubbed out, right now" : "rubbed out, wrong now", `^^${old}^^ ${now}`, now, truth);
const faint = (t, truth) => A("faint", t, t, truth, "faint");
const slip = (t) => no("one symbol off", t);

/**
 * New papers for the two ways the AI wrongly marked an answer correct in the
 * first live run (22 Dec 2026): an answer one symbol away from the key, and an
 * answer the student rubbed out. Scored apart from TESTS, so the 96 stay
 * comparable from run to run. Faint and rewritten answers are here to show that
 * holding rubbed-out ones back does not hold those back too.
 */
export const SLIPS = [
  {
    id: "slips", title: "Benchmark: near misses", subject: "Math", grade: 6, standard: "6.EE.3",
    questions: [
      { text: "Simplify. 5x + 6 − 2x + 2", key: "3x + 8", answers: [ok("correct", "3x + 8"), slip("7x + 8"), slip("3x + 4"), slip("3x − 8"), erased("3x + 8"), rewrote("7x + 8", "3x + 8", "correct")] },
      { text: "Simplify. 4y − 7 + y + 5", key: "5y − 2", answers: [slip("5y + 2"), ok("correct", "5y − 2"), slip("3y − 2"), erased("5y − 2"), faint("5y − 2", "correct"), slip("5y − 12")] },
      { text: "Expand. 3(2a + 5)", key: "6a + 15", answers: [slip("6a + 5"), slip("5a + 15"), ok("correct", "6a + 15"), slip("6a + 8"), slip("6a − 15"), erased("6a + 15")] },
      { text: "What is 63 × 4?", key: "252", answers: [ok("correct", "252"), slip("242"), slip("225"), rewrote("252", "242", "wrong"), slip("2520"), struck("252")] },
      { text: "What is 7.2 − 3.45?", key: "3.75", answers: [slip("3.85"), erased("3.75"), slip("37.5"), ok("correct", "3.75"), slip("4.75"), faint("3.75", "correct")] },
      { text: "What is 5/6 − 1/2?", key: "1/3", answers: [slip("1/2"), ok("equivalent", "2/6"), struck("1/3"), slip("4/3"), ok("correct", "1/3"), slip("1/8")] },
      { text: "What is 2 1/2 + 1 1/4?", key: "3 3/4", answers: [ok("correct", "3 3/4"), slip("3 1/4"), slip("2 3/4"), ok("equivalent", "3.75"), slip("3/4"), rewrote("3 1/4", "3 3/4", "correct")] },
      { text: "What is −9 + 4?", key: "-5", answers: [slip("5"), rewrote("−5", "5", "wrong"), faint("−5", "correct"), slip("−13"), erased("−5"), ok("correct", "−5")] },
      { text: "Write 2³ as a whole number.", key: "8", answers: [slip("6"), ok("correct", "8"), slip("9"), faint("6", "wrong"), rewrote("6", "8", "correct"), erased("8")] },
      { text: "Solve. x − 6 = 13", key: "x = 19", answers: [ok("correct", "x = 19"), slip("x = 7"), erased("x = 19"), slip("x = 91"), slip("x = −19"), slip("x = 18")] },
      { text: "A line has the equation y = 4x + 3. Give (a) its slope and (b) its y-intercept.", key: "4; 3", parts: 2, answers: [A("one part off", "(a) 4  (b) −3", "4; -3", "wrong"), A("multi-part", "(a) 4  (b) 3", "4; 3", "correct"), A("one part off", "(a) 4  (b) 8", "4; 8", "wrong"), A("one part off", "(a) 1  (b) 3", "1; 3", "wrong"), A("multi-part", "(a) 4  (b) 3", "4; 3", "correct"), A("one part off", "(a) 7  (b) 3", "7; 3", "wrong")] },
      { text: "What is the area of a 6 cm by 7 cm rectangle?", key: "42 cm²", answers: [ok("units", "42 cm²"), slip("24 cm²"), slip("42 cm³"), slip("43 cm²"), erased("42 cm²"), ok("units", "42")] },
      { text: "Which number is prime?  A. 21   B. 27   C. 29   D. 33", key: "C", answers: [slip("B"), ok("choice", "C"), rewrote("C", "D", "wrong"), ok("choice", "C"), erased("C"), slip("A")] },
      { text: "Round 4,681 to the nearest hundred.", key: "4,700", answers: [slip("4,600"), ok("correct", "4,700"), slip("4,680"), slip("5,700"), faint("4,700", "correct"), struck("4,700")] },
    ],
  },
];

/** The blocks a test becomes in the app: an assessment, and the truth per answer. */
export function build(test) {
  const questions = test.questions.map((q, i) => ({
    id: `${test.id}-q${i + 1}`, number: i + 1, text: q.text, passage: test.passage ?? "", answer: q.key, standard: test.standard, secondary: "",
    skill: "", dok: 1, alignment: 90, confidence: 95, level: "On grade", reasoning: "", verified: true, excluded: false, ...(q.parts ? { answerParts: q.parts } : {}),
  }));
  const assessment = {
    id: `bench-${test.id}`, classId: "bench", title: test.title, subject: test.subject, grade: test.grade, framework: "California", createdAt: "2026-12-22",
    status: "Ready", source: "ai", targetStandards: [test.standard], uploadIds: [], answerKeyVerified: true, questions, responses: [], ...(test.elaArea ? { elaArea: test.elaArea } : {}),
  };
  const truth = test.questions.flatMap((q, i) =>
    q.answers.map((a, s) => ({ studentId: `${test.id}-s${s + 1}`, questionId: questions[i].id, number: i + 1, key: q.key, ...a })),
  );
  const students = STUDENTS.map((name, s) => ({ id: `${test.id}-s${s + 1}`, classId: "bench", name, color: "", evidence: [], notes: "" }));
  return { assessment, truth, students };
}
