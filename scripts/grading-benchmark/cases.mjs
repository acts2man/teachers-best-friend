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
