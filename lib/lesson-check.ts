/**
 * Wrong answers in a lesson's printed key. Two checks: arithmetic slips, worked
 * out here with nothing sent anywhere, and a second AI solve of the questions
 * (checkDiffers), whose answers are saved beside them as `check`. An AI-written lesson
 * can print a wrong answer key, and nobody checked it before the class did
 * (GRADE-17, 22 Dec 2026).
 *
 * A false alarm on a right answer is worse than a miss, so for slips only a
 * question that is itself a bare sum is judged ("What is 47 × 38?"), against an answer
 * that is a number or that sum written out. Sums inside worked answers are
 * NOT judged: a rounded step, a sum split over two lines and a wrong sum
 * printed on purpose ("What did Ana do?") all look like slips. No note is not
 * a sign that an answer was checked.
 */

const ARITHMETIC = /^[\d\s.,()+\-−–×÷*/·]{1,200}$/;

/** The value of plain arithmetic, or null when it is anything else. "2/3" is
 * one number, so 6 ÷ 2/3 is 9; "1 1/2" is one number too. */
function valueOf(text: string): number | null {
  const s = text.trim();
  // "3-5" may be a range or a hyphenated mixed number.
  if (!ARITHMETIC.test(s) || /\d[-–]|,(?!\d{3}(?!\d))/.test(s)) return null;
  const tokens = s
    .replace(/,/g, "")
    .replace(/[−–]/g, "-")
    .match(/\d+ \d+\/\d+|\d+\/\d+|\d*\.\d+|\d+|[-+×÷*/·().]/g);
  if (!tokens) return null;
  let at = 0;
  const factor = (): number => {
    const t = tokens[at++] ?? "";
    if (t === "-") return -factor();
    if (t === "(") {
      const v = sum();
      if (tokens[at++] !== ")") throw new Error("bracket");
      return v;
    }
    const m = t.match(/^(?:(\d+) )?(\d+)\/(\d+)$/);
    if (m) return Number(m[1] ?? 0) + Number(m[2]) / Number(m[3]);
    if (!/^\d*\.?\d+$/.test(t)) throw new Error("number");
    return Number(t);
  };
  const product = (): number => {
    let v = factor();
    for (let t = tokens[at]; t && "×*·÷/".includes(t); t = tokens[at]) {
      at++;
      v = "÷/".includes(t) ? v / factor() : v * factor();
    }
    return v;
  };
  const sum = (): number => {
    let v = product();
    for (let t = tokens[at]; t === "+" || t === "-"; t = tokens[at]) {
      at++;
      v = t === "+" ? v + product() : v - product();
    }
    return v;
  };
  try {
    const v = sum();
    return at === tokens.length && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

const ONE_NUMBER = /^[-−]?(?:\d+ \d+\/\d+|\d+\/\d+|[\d,]*\.?\d+)$/;

/** Equal, or close enough to be a rounding: "10 ÷ 3 = 3.33", "47 + 38 = 90",
 * "100 ÷ 7 = 14". */
function agrees(value: number, shown: string): boolean {
  const v = valueOf(shown);
  if (v === null) return true;
  const off = Math.abs(v - value);
  if (off <= 1e-9 * Math.max(1, Math.abs(value))) return true;
  const digits = shown.replace(/[^\d.]/g, "");
  if (digits.includes(".")) return off <= 10 ** -digits.split(".")[1].length;
  if (!Number.isInteger(v)) return false;
  // A whole number for something that is not one may drop the rest on purpose.
  if (!Number.isInteger(value) && off < 1) return true;
  const zeros = v === 0 ? 0 : (digits.match(/0+$/)?.[0].length ?? 0);
  return zeros > 0 && off <= 10 ** zeros / 2;
}

const show = (v: number) => {
  const r = Number.isInteger(v) ? v || 0 : Number(v.toPrecision(6));
  return (Math.abs(r - v) > 1e-9 * Math.abs(v) ? "about " : "") + r.toLocaleString("en-US", { maximumFractionDigits: 12 }).replace("-", "−");
};

/**
 * What to tell the teacher about one printed question, or "" when nothing is
 * plainly wrong: "47 × 38 is 1,786, not 1,776."
 */
export function arithmeticSlip(item: { q: string; a: string }): string {
  const plain = (s: string) => s.slice(0, 2000).trim().replace(/(\d) ?x ?(?=\d)/g, "$1 × ");
  const asked = plain(item.q)
    .replace(/^(?:what is|find|compute|calculate|evaluate|solve|work out|multiply|add|subtract|divide)\b:?/i, "")
    .replace(/[\s_?.=]+$/, "")
    .trim();
  const sides = plain(item.a).replace(/\.$/, "").split("=").map((s) => s.trim());
  const shown = sides[sides.length - 1];
  const same = (s: string) => s.replace(/\s/g, "");
  if (sides.length > 2 || (sides.length === 2 && same(sides[0]) !== same(asked))) return "";
  // "100 ÷ 20/4" can be read two ways, and "- 3 + 5" or
  // "(2) −3 + 5" may start with a list mark.
  if (ONE_NUMBER.test(asked) || !ONE_NUMBER.test(shown) || /^[-−–]\s|^\(\d+\)\s|÷.*\/|\/.*÷/.test(asked)) return "";
  const value = valueOf(asked);
  return value === null || agrees(value, shown) ? "" : `${asked} is ${show(value)}, not ${shown}.`;
}

type Item = { q: string; a: string; check?: string };

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

/** Every number in some text, and how it was written. */
function numbersIn(text: string): { value: number; negative: boolean; decimals: number }[] {
  const plain = text
    .replace(/(\d),(?=\d{3}(?!\d))/g, "$1")
    .replace(/(\d)\s*(?=[¼-¾⅐-⅞])/g, "$1 ")
    .replace(/[¼-¾⅐-⅞]/g, (c) => c.normalize("NFKD").replace("⁄", "/"))
    .replace(/[−–]/g, "-")
    .replace(/\bnegative\s+/gi, "-")
    .replace(/\b[a-z]+\b/gi, (w) => (WORDS.includes(w.toLowerCase()) ? String(WORDS.indexOf(w.toLowerCase())) : w));
  return [...plain.matchAll(/(-\s*[$£€]?\s*)?(\d+ \d+\/\d+|\d+\/\d+|\d*\.\d+|\d+)/g)].map((m) => {
    const [whole, part] = m[2].includes(" ") ? m[2].split(" ") : ["0", m[2]];
    const [n, d] = part.split("/");
    return {
      value: Number(whole) + Number(n) / Number(d ?? 1),
      negative: !!m[1],
      decimals: part.includes(".") ? part.split(".")[1].length : 0,
    };
  });
}

/** Near enough to be the same number written another way: rounded, worked out
 * with 3.14 for π, rounded up to a whole (7 buses for 6.8), or as cents or a
 * percent. */
function sameNumber(a: { value: number; decimals: number }, b: { value: number; decimals: number }, money: boolean): boolean {
  const off = Math.abs(a.value - b.value);
  if (off < 1e-9 || [a, b].some((x) => x.decimals && off <= 0.5 * 10 ** -x.decimals + 1e-9)) return true;
  // 0.66 for 2/3: cut off, not rounded.
  if ([[a, b], [b, a]].some(([x, y]) => x.decimals > 1 && !y.decimals && !Number.isInteger(y.value) && off < 10 ** -x.decimals)) return true;
  if (!money && off < 1 && Number.isInteger(a.value) !== Number.isInteger(b.value) && Math.max(a.value, b.value) > 1) return true;
  if (!money && a.decimals && b.decimals && off <= 0.002 * Math.max(a.value, b.value)) return true;
  // 66.7% and 33% for 2/3 and 1/3; 50¢ for $0.50.
  const percent = (x: typeof a, y: typeof a) => Math.abs(x.value * 100 - y.value) <= (Number.isInteger(x.value * 100) ? 1e-9 : 0.5 * 10 ** -y.decimals + 1e-9);
  return percent(a, b) || percent(b, a);
}

/** A number written in a way this file does not read: powers, roots, ratios and
 * times, ranges, estimates, place value, repeating decimals, and number words
 * past twelve. */
const UNREAD =
  /\.\.\.|…|\brepeating\b|\d\s+(?:out of|to|in|by|per|for every|r)\s+\d|\bof\s+\d|\b(?:tens|ones|hundreds|thousands)\b|[\^√π±≈<>≤≥⁰¹²³⁴-⁹]|\d\s*:\s*\d|×\s*10\b|\b(?:hal(?:f|ves)|thirds?|quarters?|fourths?|fifths?|sixths?|sevenths?|eighths?|ninths?|tenths?|hundredths?|thousandths?|\w+teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty|hundred|thousand|million|dozens?|twice|double|squared|cubed|between|at (?:least|most)|(?:more|less|greater|fewer) than|about|around|roughly|approximately|estimate[ds]?)\b/i;
/** An answer that is an opinion, an example or an explanation. */
const TOLD = /\b(?:var(?:y|ies)|samples?|examples?|possible|because|correct|incorrect|right|wrong|mistakes?|errors?|agree|disagree)\b|^\s*(?:yes|no|true|false)\b/i;

const UNITS: [string, RegExp][] = [
  ["dollar", /[$]|\bdollars?\b/i], ["cent", /¢|\bcents?\b/i], ["hour", /\bh(?:ou)?rs?\b|\d\s*h\b/i], ["minute", /\bmin(?:ute)?s?\b/i], ["second", /\bsec(?:ond)?s?\b/i], ["day", /\bdays?\b/i], ["week", /\bweeks?\b/i],
  ["month", /\bmonths?\b/i], ["year", /\byears?\b/i], ["inch", /\binch(?:es)?\b|\d\s*(?:in\b|")/i], ["foot", /\bf(?:oo|ee)?t\b|\d\s*'/i],
  ["yard", /\by(?:ar)?ds?\b/i], ["mile", /\bmi(?:les?)?\b/i], ["mm", /\bmm\b|millimet/i], ["cm", /\bcm\b|centimet/i], ["km", /\bkm\b|kilomet/i],
  ["m", /\d\s*m\b|\bmet(?:er|re)s?\b/i], ["mg", /\bmg\b|milligram/i], ["kg", /\bkg\b|kilogram/i], ["g", /\d\s*g\b|\bgrams?\b/i],
  ["ounce", /\boz\b|\bounces?\b/i], ["pound", /\blbs?\b|\bpounds?\b/i], ["ton", /\btons?\b/i], ["ml", /\bml\b|millilit/i], ["l", /\d\s*l\b|\blit(?:er|re)s?\b/i],
  ["cup", /\bcups?\b/i], ["pint", /\bpints?\b|\bpt\b/i], ["quart", /\bquarts?\b|\bqt\b/i], ["gallon", /\bgal(?:lon)?s?\b/i],
  ["coin", /\b(?:pennies|penny|nickels?|dimes?|quarters?)\b/i],
];
/** How many of one unit make another: 1/2 hour is 30, if the check left "minutes" out. */
const FACTORS = [2, 3, 4, 7, 8, 10, 12, 16, 24, 36, 52, 60, 100, 1000, 3600, 5280];

/**
 * Whether a second, separate solve of the question plainly disagrees with the
 * printed answer (Troy, 22 Dec 2026, GRADE-17). Only a short number answer is
 * judged -- "106", "x = 16", "(2, 0)", "8 bags, 4 left" -- against a printed
 * answer that also gives plain numbers in the same units, and only when the
 * printed one does not hold that number anywhere. The one exception is "no
 * solution" or "infinitely many" printed where numbers were found. Anything else
 * is NOT judged, so no note never means the answer was found right.
 */
export function checkDiffers(printed: string, check: string | undefined): boolean {
  const zero = /\b(?:above|below) zero\b/gi;
  const found = (check ?? "").trim().replace(/^[a-z]\s*=\s*/i, "").replace(zero, "").trim();
  if (!found || !printed.trim()) return false;
  const none = /\bno solutions?\b/i, many = /infinite(ly)?\b/i;
  const saysNone = none.test(printed) && !many.test(printed), saysMany = many.test(printed) && !none.test(printed);
  if ((none.test(found) && saysMany) || (many.test(found) && saysNone)) return true;
  // Units may be one letter ("5 m"); any other lone letter is a variable.
  const bare = found.replace(/(\d)\s*(?:m|g|l|s|h|r)\b/gi, "$1 ");
  if (found.length > 60 || found.split(/\s+/).length > 8 || UNREAD.test(found) || TOLD.test(found) || /=|\d\s*[+×*÷]/.test(found) || /(?:^|[^a-z])[a-z](?![a-z])/i.test(bare)) return false;
  const want = numbersIn(found), shown = numbersIn(printed.replace(zero, ""));
  if (!want.length) return false;
  if (saysNone || saysMany) return !shown.length && want.some((n) => n.value !== 0);
  if (!shown.length || UNREAD.test(printed) || TOLD.test(printed) || /\bsolutions?\b/i.test(printed + found)) return false;
  // "240 + 18" with no "=" is left for the class to finish.
  if (!printed.includes("=") && /\d\s*(?:[+×*·÷]|x(?=\s*\d)|\s[-−–]\s|[-−–]\d|\()/i.test(printed)) return false;
  const money = /[$£€]|dollar/i.test(printed + found);
  const missing = want.filter((n) => !shown.some((m) => sameNumber(n, m, money)));
  // "8 remainder 4" may be printed as "8 4/6": one of the two is enough.
  if (/remainder|left|\dr|\d r/i.test(found) ? missing.length === want.length : missing.length > 0) {
    const units = (s: string) => UNITS.filter(([, pattern]) => pattern.test(s)).map(([name]) => name);
    const theirs = units(found), ours = units(printed);
    if (theirs.join() === ours.join()) return true;
    // The same amount in other units, or with its unit left out, is not a slip.
    if ((theirs.length && ours.length) || theirs.length + ours.length > 1) return false;
    return !want.some((n) => shown.some((m) => FACTORS.some((f) => Math.abs(n.value - m.value * f) < 1e-6 || Math.abs(m.value - n.value * f) < 1e-6)));
  }
  // The right size with the wrong sign, -4 for 4 or 4 for -4. With a word beside
  // it ("spent $5") the sign may be in the word.
  return !/[a-z]/i.test(printed.replace(/^[a-z]\s*=/i, "") + found) && want.some((n) => n.value > 0 && !shown.some((m) => m.negative === n.negative && sameNumber(n, m, money)));
}

/** What to tell the teacher about one printed question, or "". */
export function answerNote(item: Item): string {
  const slip = arithmeticSlip(item);
  if (slip) return slip;
  return checkDiffers(item.a, item.check) ? `a second AI check got ${item.check!.trim()}. Either one could be wrong.` : "";
}

const SECTIONS = ["practice", "exit"] as const;
type Questions = Record<(typeof SECTIONS)[number], Item[]>;

/** The lesson's questions as the second check is sent them: no answers. */
export function lessonProblems(content: Questions): string[] {
  return SECTIONS.flatMap((s) => content[s].map((x) => x.q.trim().slice(0, 2000)));
}

/** What a second check found, by question text. */
export type Found = Record<string, string>;

/** The lesson with what the second check found beside each question. Matched on
 * the question's own words, so a question changed since it was sent gets none. */
export function withChecks<T extends Questions>(content: T, found: Found): T {
  const add = (items: Item[]) =>
    items.map((x) => {
      const check = found[x.q.trim().slice(0, 2000)];
      return check && check !== x.check ? { ...x, check } : x;
    });
  const practice = add(content.practice), exit = add(content.exit);
  const same = practice.every((x, i) => x === content.practice[i]) && exit.every((x, i) => x === content.exit[i]);
  return same ? content : { ...content, practice, exit };
}

/** Every answer worth a second look in a lesson, by where it is. */
export function lessonSlips(content: Questions) {
  return SECTIONS.flatMap((section) =>
    content[section].flatMap((item, index) => {
      const slip = answerNote(item);
      return slip ? [{ section, index, slip }] : [];
    }),
  );
}
