/**
 * Arithmetic slips in a lesson's printed answers, worked out here and not by
 * the AI: nothing is sent anywhere and nothing is stored. An AI-written lesson
 * can print a wrong answer key, and nobody checked it before the class did
 * (GRADE-17, 22 Dec 2026).
 *
 * A false alarm on a right answer is worse than a miss, so only a question
 * that is itself a bare sum is judged ("What is 47 × 38?"), against an answer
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

/** Every slip in a lesson's practice and exit ticket, by where it is. */
export function lessonSlips(content: { practice: { q: string; a: string }[]; exit: { q: string; a: string }[] }) {
  return (["practice", "exit"] as const).flatMap((section) =>
    content[section].flatMap((item, index) => {
      const slip = arithmeticSlip(item);
      return slip ? [{ section, index, slip }] : [];
    }),
  );
}
