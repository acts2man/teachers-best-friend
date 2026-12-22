/**
 * Comparing two written math answers the way a careful teacher would: the
 * same value written differently is the same answer, and anything that might
 * not be is reported as not the same.
 *
 * Used where the app checks its own work -- comparing the answer key it worked
 * out against a second, independent solve -- never to give a student credit.
 * Student answers are judged by the grading model's verdict and the teacher.
 *
 * The rule that matters most: a sign is never ignored. "2x/(x²+4)" and
 * "2x/(x²−4)" are different, "4" and "−4" are different. Every path through
 * here either evaluates both expressions numerically (so a sign changes the
 * value) or compares the text with the sign still in it.
 */

export type Verdict = "same" | "different";

/**
 * LaTeX the model may use for a read answer, rewritten as plain math.
 *
 * Without this a read like "\\frac{2x}{x^2+4}" could not be evaluated, so the
 * check that a "match" really equals the key (provablyDifferent) had nothing to
 * compare and let the model's word stand: a sign flip written that way would
 * be marked correct. No saved read has come back as LaTeX so far (0 of 841 on
 * 12 Oct 2026); this closes the gap before one does. Innermost fractions first,
 * so nested ones unwind.
 */
function fromLatex(raw: string): string {
  if (!raw.includes("\\")) return raw;
  // A command ends where its letters end: "x\\le2" is "x <= 2". (A word
  // boundary missed that, because a digit is a word character.)
  const cmd = (names: string) => new RegExp("\\\\(?:" + names + ")(?![a-zA-Z])", "g");
  let s = raw.replace(cmd("left|right"), "");
  // Operators first, so "\\cdot2\\frac{1}{2}" and "\\cdot 2\\frac{1}{2}" read the same.
  s = s.replace(cmd("cdot|times"), "*").replace(cmd("div"), "/");
  // A mixed number, "2\\frac{1}{2}" or "12\\frac{1}{2}", is the whole part
  // PLUS the fraction -- not times it, and the whole part is every digit (it
  // used to take only the last one, reading 12 1/2 as 2.5). Not after a
  // letter, digit, "." or "^", where the number is part of something else.
  s = s.replace(/(^|[^\w.^}])(\d+)\s*\\[dt]?frac\s*\{(\d+)\}\s*\{(\d+)\}/g, "$1($2+$3/$4)");
  for (let i = 0; i < 6; i++)
    s = s
      .replace(/\^\{([^{}]*)\}/g, "^($1)")
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, "sqrt($1)")
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "(($1)/($2))");
  s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, "sqrt($1)");
  s = s.replace(cmd("pi"), "pi");
  s = s
    .replace(cmd("leqslant|leq|le"), "<=")
    .replace(cmd("geqslant|geq|ge"), ">=")
    .replace(cmd("lt"), "<")
    .replace(cmd("gt"), ">")
    .replace(cmd("neq|ne"), "!=")
    .replace(cmd("infty"), "∞");
  return s.replace(/\\[,;:! ]/g, "");
}

const SUPERSCRIPTS = "\u2070\u00B9\u00B2\u00B3\u2074\u2075\u2076\u2077\u2078\u2079";
/** "10\u00B9\u00B2" as "10^12", "x\u207B\u00B2" as "x^-2": a run of superscripts is one power.
 * Only after what is raised: "\u00B9/\u2082" is a fraction, not a power. */
const powers = (s: string) =>
  s.replace(/(\u207B?)([\u2070\u00B9\u00B2\u00B3\u2074-\u2079]+)/g, (all, minus, run, at, whole) =>
    /[\p{L}\d)\]}]\s?$/u.test(whole.slice(0, at)) ? "^" + (minus ? "-" : "") + [...run].map((c) => SUPERSCRIPTS.indexOf(c)).join("") : all,
  );

/** "1½" as "1 ½". NFKC alone turns it into "11/2", an answer nobody wrote. */
const spaceFractions = (s: string) => s.replace(/(\d)\s*([\u00BC-\u00BE\u2150-\u215E])/g, "$1 $2");

/**
 * "1 1/2" as "(1+1/2)": a mixed number is the whole part plus the fraction.
 *
 * Without this the space was simply dropped, so "1 1/2" read as 11/2: a right
 * answer of 3/2 or 1.5 went to Unsure as "the value differs", and 11/2 passed
 * for 1 1/2. Only a proper fraction after a whole number that is not part of
 * something else ("x^2 1/2", "2.1 1/2" are left alone). What follows may be a
 * variable, a bracket or a unit: "1 1/2x" is 1.5x. A minus in front stays
 * in front of the bracket, so "-1 1/2" is -1.5.
 */
const mixedNumbers = (s: string) =>
  s.replace(/(^|[^\w.^)/\s]|[^\w.^)/\s]\s+|[a-z]\s*[=:]\s*|\b(?:is|or|and)\s+)(\d+)\s+(\d+)\s*\/\s*(\d+)(?![\d.^/])/gi, (all, before, whole, n, d) =>
    Number(n) < Number(d) ? `${before}(${whole}+${n}/${d})` : all,
  );

/** Characters people and models use that mean the same thing. */
function canonical(raw: string): string {
  return (
    // Superscripts first: NFKC below would turn x² into "x2".
    powers(spaceFractions(fromLatex(raw)))
      .normalize("NFKC")
      .replace(/[\u2212\u2012\u2013\u2014\u2010\uFE63\uFF0D]/g, "-") // minus signs and dashes
      .replace(/[\u00D7\u22C5\u00B7]/g, "*") // times signs and dots
      .replace(/\u00F7/g, "/")
      .replace(/\u2044/g, "/") // fraction slash
      .replace(/\u221A/g, "sqrt")
      .replace(/\u03C0/g, "pi")
      .replace(/[\u201C\u201D\u2018\u2019"']/g, "")
      .replace(/[[{]/g, "(")
      .replace(/[\]}]/g, ")")
      .toLowerCase()
      .trim()
  );
}

/**
 * The final answer alone, without the commentary a key tends to carry:
 * "x = 15/2; x=5 is excluded", "5/(x+2), with x ≠ 0, −2", "x = −4, no
 * extraneous solution". Domain restrictions and notes are dropped; the
 * answer itself, sign included, is kept.
 */
export function finalAnswer(raw: string): string {
  let s = mixedNumbers(canonical(raw));
  // "x is 5" says "x = 5": cut at "is" below, it was just "x", so "x is 5"
  // and "x is 6" read as the same answer (gap G14).
  s = s.replace(/^\s*([a-z])\s+is\s+(?=[-+\d.($])/, "$1 = ");
  // Notes after a separator: "; x=5 is excluded", ", with x ≠ 0", "(x ≠ 2)".
  s = s.split(/;|\bwith\b|\bwhere\b|\bfor\b|\bno extraneous\b|\bexcluded\b|\bextraneous\b|\bis\b|\bbecause\b|\bequivalently\b|,\s*or\b|\brestrictions?\b/)[0];
  // A second clause naming another value: "x = 2, x = 0 is extraneous".
  s = s.replace(/,\s*[a-z]\s*=.*$/, "");
  s = s.replace(/,?\s*\(?\s*[a-z]\s*(≠|!=|<>)[^)]*\)?\s*$/g, "");
  s = s.replace(/,?\s*[a-z]\s*(≠|!=)\s*[-\d.,\s/a-z]*$/g, "");
  // "x = 15/2 = 7.5" -> the last side; "x = -4" -> "-4". Only for a single
  // variable on the left, so an equation answer ("y = 2x + 1") keeps its rhs.
  // "x = -4" -> "-4": a single variable on the left is the answer's label.
  // Longer chains are left to collapseChain, which checks they agree.
  const sides = s.split("=").map((p) => p.trim()).filter(Boolean);
  if (sides.length > 1 && /^[a-z]$/.test(sides[0])) s = sides.slice(1).join("=");
  return s.replace(/[.,]\s*$/, "").replace(/\s+/g, "").trim();
}

// ---- A tiny, safe arithmetic evaluator (no eval) ---------------------------

type Tok = { t: "num"; v: number } | { t: "id"; v: string } | { t: "op"; v: string };

function tokenize(s: string): Tok[] | null {
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const v = Number(s.slice(i, j));
      if (!Number.isFinite(v)) return null;
      out.push({ t: "num", v });
      i = j;
      continue;
    }
    if (/[a-z]/.test(c)) {
      let j = i;
      while (j < s.length && /[a-z]/.test(s[j])) j++;
      const word = s.slice(i, j);
      // Known words stay whole; anything else is a run of single variables
      // ("xy" is x*y), as a student writes it.
      if (word === "sqrt" || word === "pi") out.push({ t: "id", v: word });
      else for (const ch of word) out.push({ t: "id", v: ch });
      i = j;
      continue;
    }
    if ("+-*/^()".includes(c)) {
      out.push({ t: "op", v: c });
      i++;
      continue;
    }
    return null;
  }
  // Implied multiplication: 2x, 3(x+1), (x+1)(x-1), x(x+2).
  const withMul: Tok[] = [];
  for (const tok of out) {
    const prev = withMul[withMul.length - 1];
    const prevEnds =
      prev && (prev.t === "num" || (prev.t === "id" && prev.v !== "sqrt") || (prev.t === "op" && prev.v === ")"));
    const startsValue = tok.t === "num" || tok.t === "id" || (tok.t === "op" && tok.v === "(");
    // "&" is multiplication written without a sign. It binds tighter than an
    // explicit * or /, the way answer keys and graphing calculators read it:
    // "3x/2(x-3)" is 3x over 2(x-3), "1/2x" is 1 over 2x.
    if (prevEnds && startsValue) withMul.push({ t: "op", v: "&" });
    withMul.push(tok);
  }
  return withMul;
}

/** Evaluates at given variable values; NaN when it cannot. */
function evaluate(tokens: Tok[], vars: Record<string, number>): number {
  let i = 0;
  const peek = () => tokens[i];
  const take = () => tokens[i++];
  function primary(): number {
    const tok = take();
    if (!tok) return NaN;
    if (tok.t === "num") return tok.v;
    if (tok.t === "id") {
      if (tok.v === "pi") return Math.PI;
      if (tok.v === "sqrt") return Math.sqrt(unary());
      return tok.v in vars ? vars[tok.v] : NaN;
    }
    if (tok.v === "(") {
      const v = sum();
      if (take()?.v !== ")") return NaN;
      return v;
    }
    return NaN;
  }
  function power(): number {
    const base = primary();
    if (peek()?.t === "op" && peek()!.v === "^") {
      take();
      return Math.pow(base, unary());
    }
    return base;
  }
  function unary(): number {
    if (peek()?.t === "op" && (peek()!.v === "-" || peek()!.v === "+")) {
      const sign = take()!.v === "-" ? -1 : 1;
      return sign * unary();
    }
    return power();
  }
  function implied(): number {
    let v = unary();
    while (peek()?.t === "op" && peek()!.v === "&") {
      take();
      v *= unary();
    }
    return v;
  }
  function product(): number {
    let v = implied();
    while (peek()?.t === "op" && (peek()!.v === "*" || peek()!.v === "/")) {
      const op = take()!.v;
      const r = implied();
      v = op === "*" ? v * r : v / r;
    }
    return v;
  }
  function sum(): number {
    let v = product();
    while (peek()?.t === "op" && (peek()!.v === "+" || peek()!.v === "-")) {
      const op = take()!.v;
      const r = product();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  }
  const v = sum();
  return i === tokens.length ? v : NaN;
}

const SAMPLE_POINTS = [0.37, 1.91, -2.73, 3.3, -0.61, 5.17];

/**
 * Whether two answers are the same answer.
 *
 * Both are reduced to the final answer, then -- when both read as arithmetic
 * in the same variables -- evaluated at several points and compared. That is
 * what makes "15/2" and "7.5", or "2x/(x^2-4)" and "2x/((x-2)(x+2))", the same,
 * while "-4" and "4" (or a + where a − belongs) come out different. Anything
 * that does not read as arithmetic is compared as text, sign included. When in
 * doubt the answer is "different": a disagreement sends the question to the
 * teacher, and a teacher glancing at a question is cheap.
 */
/**
 * "(2x+4)/(x(x+1)) = 2(x+2)/(x(x+1))" or "15/2 = 7.5": the same answer shown
 * in two forms. Reduced to its last form, but only when every form really is
 * the same value -- an actual equation ("2x + 3y = 6") is left whole and
 * compared as written, so two different equations never collapse to "6".
 */
function collapseChain(s: string): string {
  if (!s.includes("=")) return s;
  const sides = s.split("=").filter(Boolean);
  if (sides.length < 2) return s;
  for (let i = 1; i < sides.length; i++)
    if (sameValue(sides[i - 1], sides[i]) !== true) return s;
  return sides[sides.length - 1];
}

/** true / false when both sides evaluate in the same variables; null when
 * they cannot be compared that way. */
function sameValue(fa: string, fb: string): boolean | null {
  const ta = tokenize(fa);
  const tb = tokenize(fb);
  if (!ta || !tb) return null;
  const names = (ts: Tok[]) =>
    [...new Set(ts.filter((t) => t.t === "id" && t.v !== "pi" && t.v !== "sqrt").map((t) => t.v))].sort();
  const va = names(ta);
  const vb = names(tb);
  if (va.join() !== vb.join()) return null;
  let compared = 0;
  for (const [k, x] of SAMPLE_POINTS.entries()) {
    const vars: Record<string, number> = {};
    va.forEach((n, j) => (vars[n] = x + j * 0.53 + k * 0.01));
    const ra = evaluate(ta, vars);
    const rb = evaluate(tb, vars);
    if (!Number.isFinite(ra) || !Number.isFinite(rb)) continue;
    compared++;
    const scale = Math.max(1, Math.abs(ra), Math.abs(rb));
    if (Math.abs(ra - rb) > 1e-9 * scale) return false;
  }
  return compared >= 2 ? true : null;
}

/** The "; "-separated parts of a multi-part answer, or null when either side
 * is a single answer or the two have different numbers of parts (then the
 * whole-answer comparison below decides, as before -- a key whose second part
 * is a note, "x = 15/2; x = 5 is excluded", stays a single answer). */
const splitParts = (s: string) => s.split(";").map((p) => p.trim()).filter(Boolean);
const multiPart = (s: string) => splitParts(s).length > 1;

function pairedParts(a: string, b: string): [string, string][] | null {
  const pa = splitParts(a);
  const pb = splitParts(b);
  if (pa.length < 2 || pa.length !== pb.length) return null;
  return pa.map((p, i) => [p, pb[i]]);
}

/**
 * The answer as written, LaTeX unpacked and signs normalised, but with its
 * brackets and inequality signs KEPT -- canonical() turns "[" into "(", which
 * is right for grouping and wrong for an interval, where "[2,5]" and "(2,5)"
 * are different answers.
 */
function bare(raw: string): string {
  return mixedNumbers(spaceFractions(fromLatex(raw)).normalize("NFKC").replace(/\u2044/g, "/"))
    .replace(/[\u2212\u2012\u2013\u2014\u2010\uFE63\uFF0D]/g, "-")
    .replace(/\u2264/g, "<=")
    .replace(/\u2265/g, ">=")
    .replace(/\binf(inity)?\b/gi, "∞")
    .replace(/\boo\b/gi, "∞")
    .replace(/\s+/g, "")
    .replace(/\+∞/g, "∞")
    .toLowerCase();
}

/** "(1/2, -3)", "[2,5)", "(-∞,2]": a pair, point or interval -- its brackets
 * and its top-level items. Null for anything else. LaTeX is unpacked first,
 * so "\\left(\\frac{1}{2}, -3\\right)" is a pair too (it used to be checked
 * before, and a sign flip inside one slipped through). */
function bracketed(raw: string): { open: string; close: string; items: string[] } | null {
  const s = bare(raw);
  if (s.length < 3 || !"([".includes(s[0]) || !")]".includes(s[s.length - 1])) return null;
  const items: string[] = [];
  let depth = 0;
  let from = 1;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      depth--;
      // The opening bracket closes before the end: "(1)+(2)" is not a pair.
      if (depth === 0 && i !== s.length - 1) return null;
    } else if (c === "," && depth === 1) {
      items.push(s.slice(from, i));
      from = i + 1;
    }
  }
  items.push(s.slice(from, -1));
  return items.length >= 2 && items.every(Boolean) ? { open: s[0], close: s[s.length - 1], items } : null;
}

/** Both answers as pairs/intervals with the same number of items: whether
 * their brackets differ in a way that matters, and the items to compare. */
function pairedBrackets(a: string, b: string): { bracketsDiffer: boolean; items: [string, string][] } | null {
  const ba = bracketed(a);
  const bb = bracketed(b);
  if (!ba || !bb || ba.items.length !== bb.items.length) return null;
  // Only an interval's brackets carry meaning; "(1,3)" vs "(1,3)" as points
  // never differ by bracket. A square bracket on either side makes it one.
  const interval = /[[\]]/.test(ba.open + ba.close + bb.open + bb.close);
  return {
    bracketsDiffer: interval && (ba.open !== bb.open || ba.close !== bb.close),
    items: ba.items.map((x, i) => [x, bb.items[i]]),
  };
}

/** "x<=-2", "-2>=x" (flipped to the variable's side): a one-variable
 * inequality. Null for anything else, including an equation. */
function inequality(input: string): { v: string; op: string; rhs: string } | null {
  // "x > 2, x ≠ 5": the restriction is a note on the answer, not part of the
  // inequality -- it used to make the whole answer uncomparable.
  const raw = input.replace(/,\s*[a-z]\s*(≠|!=|\\neq?(?![a-z]))[^,]*$/i, "");
  const s = bare(raw);
  // One inequality only: "x < -2 or x > 3" (a union, in either order) is
  // left to the general comparison rather than read as its first clause.
  if (/\b(or|and)\b|,|∪|∩|(<|>).*(<|>)/.test(raw.toLowerCase()) || /(or|and)/.test(s)) return null;
  const flip: Record<string, string> = { "<": ">", ">": "<", "<=": ">=", ">=": "<=" };
  let m = s.match(/^([a-z])(<=|>=|<|>)(.+)$/);
  if (m) return { v: m[1], op: m[2], rhs: m[3] };
  m = s.match(/^(.+?)(<=|>=|<|>)([a-z])$/);
  if (m) return { v: m[3], op: flip[m[2]], rhs: m[1] };
  return null;
}

const infinite = (x: string) => x.includes("∞");

function itemSame(x: string, y: string): boolean {
  if (infinite(x) || infinite(y)) return bare(x) === bare(y);
  return compareSingle(x, y) === "same";
}

function itemProvablyDifferent(x: string, y: string): boolean {
  if (infinite(x) || infinite(y)) {
    const sign = (v: string) => (bare(v).startsWith("-") ? "-∞" : "∞");
    // ∞ against a number, or -∞ against ∞, differ; two spellings of the same
    // infinity ("+∞", "oo", "\\infty") do not.
    return infinite(x) !== infinite(y) || sign(x) !== sign(y);
  }
  return provablyDifferentSingle(x, y);
}

/**
 * Two reads of ONE answer that say the same thing: identical once spacing,
 * case and symbols are normalised, or both math that evaluates equal ("4" and
 * "4.0", "1/2" and "0.5"). No note-stripping -- unlike compareAnswers, which
 * cuts a key at "is"/"for" and would call "the slope is positive" and "the
 * slope is negative" the same (#125 review, round 4).
 */
export function sameReading(a: string, b: string): boolean {
  // Brackets kept: "(2,5)" and "[2,5]" are different readings.
  if (bare(a).replace(/["'“”‘’]/g, "") === bare(b).replace(/["'“”‘’]/g, "")) return true;
  // Evaluated only when both are plainly math: a digit or operator, and no
  // run of letters other than sqrt/pi -- otherwise "no" and "on" are the same
  // product of two variables.
  const mathy = (s: string) => /[\d+\-*/^]/.test(s) && !/[a-z]{2,}/i.test(s.replace(/sqrt|pi/gi, ""));
  if (!mathy(a) || !mathy(b)) return false;
  const fa = mixedNumbers(canonical(a)).replace(/\s+/g, "");
  const fb = mixedNumbers(canonical(b)).replace(/\s+/g, "");
  if (/[[\]{}]/.test(a + b)) return false;
  return fa === fb || sameValue(fa, fb) === true;
}

/**
 * The parts of a multi-part question, paired in order, or null when order does
 * not matter. A key lists its answers in the order the question asks, so
 * "-3; 2" is not "2; -3". Values that all carry one letter ("x = 2; x = -3")
 * are the solutions of one equation, right in any order.
 */
function orderedParts(a: string, b: string): [string, string][] | null {
  const letters = (s: string) => splitParts(s).map((p) => plain(p).match(/^([a-z]) ?= ?/)?.[1]);
  const oneLetter = (ls: (string | undefined)[]) => !!ls[0] && ls.every((l) => l === ls[0]);
  const la = letters(a);
  const lb = letters(b);
  if (oneLetter(la) || oneLetter(lb)) return null;
  // "y = 3; x = 2" for "x = 2; y = 3": each says which answer it is.
  if (la.every(Boolean) && lb.every(Boolean)) return null;
  return pairedParts(a, b);
}

/** `ordered`: both answer a question that asks for several things in order. */
export function compareAnswers(a: string, b: string, ordered = false): Verdict {
  const inOrder = ordered ? orderedParts(a, b) : null;
  if (inOrder) return inOrder.every(([x, y]) => compareAnswers(x, y) === "same") ? "same" : "different";
  // Two lists of values ("x = 3, x = -3", "±3", "2; -3"): the same values,
  // and as many of them. finalAnswer below keeps only the first one, so
  // "x = 3, x = -3" and "x = 3" used to be "same" (gap G14).
  const sa = valueList(a);
  const sb = valueList(b);
  if (sa && sb) return listsDiffer(sa, sb) ? "different" : "same";
  const parts = pairedParts(a, b);
  if (parts) return parts.every(([x, y]) => compareOne(x, y) === "same") ? "same" : "different";
  // Both multi-part, but a different number of parts: not the same answer.
  if (multiPart(a) && multiPart(b)) return "different";
  return compareOne(a, b);
}

function compareOne(a: string, b: string): Verdict {
  const br = pairedBrackets(a, b);
  if (br) return !br.bracketsDiffer && br.items.every(([x, y]) => itemSame(x, y)) ? "same" : "different";
  const ia = inequality(a);
  const ib = inequality(b);
  if (ia && ib) return ia.v === ib.v && ia.op === ib.op && itemSame(ia.rhs, ib.rhs) ? "same" : "different";
  return compareSingle(a, b);
}

function compareSingle(a: string, b: string): Verdict {
  const fa = collapseChain(finalAnswer(a));
  const fb = collapseChain(finalAnswer(b));
  if (!fa || !fb) return fa === fb ? "same" : "different";
  if (fa === fb) return "same";
  return sameValue(fa, fb) === true ? "same" : "different";
}

/**
 * True only when both answers evaluate as numbers or expressions and their
 * values PROVABLY differ (checked at several points). Used to catch a
 * grading model's "match" on an answer that is not the key's value -- a sign
 * off, 5 for 6 -- without second-guessing answers that are words or choices,
 * where this returns false and the model's verdict stands.
 *
 * Also true (gap G14) when a key's unit, label or list hid the difference
 * from the evaluator: "-12" for "12 cm³", "12 m" for "12 cm", "2; -3" or "3"
 * for "x = ±3". Anything this cannot read is NOT a difference: a key's label
 * ("Select:", "B."), a unit or noun the student left off, a thousands comma,
 * prose around the number -- the model's match stands.
 *
 * When both sides read as a list of numbers, or both as a lone number, that
 * reading decides: it sees past the label and the unit, which the evaluator
 * below reads as variables ("(C) 1,250 cm" is c·1250·c·m to it, and "y = -1;
 * x = 2" is only its first part).
 */
export function provablyDifferent(a: string, b: string, ordered = false): boolean {
  const inOrder = ordered ? orderedParts(a, b) : null;
  if (inOrder) return inOrder.some(([x, y]) => provablyDifferent(x, y));
  const la = valueList(a);
  const lb = valueList(b);
  if (la && lb) return listsDiffer(la, lb);
  const qa = quantity(a);
  const qb = quantity(b);
  if (qa && qb) return quantitiesDiffer(qa, qb);
  // A plain number is never a power of a variable: "12" is not "12x^2".
  if ((qa && variablePower(b)) || (qb && variablePower(a))) return true;
  return provablyDifferentByValue(a, b);
}

/** Every number written after this name, working included: "y = 14 - 11 = 3"
 * gives 14, -11 and 3. `letter` reads "a)", "(a)" and "a." instead of "a =". */
function numbersNamed(name: string, written: string, letter: boolean): string[] {
  const label = letter ? String.raw`\(?\b${name}\s*[.)]` : String.raw`(?:^|[^a-z])${name}\s*(?:[=:]|is\b)`;
  // Up to the next part: a comma, a new line, "x =", "b)".
  const chain = new RegExp(label + String.raw`((?:(?!;|\n|,(?!\d{3}(?!\d))|\b[a-z]+\s*[=:]|\(?\b[a-h]\s*[.)])[^])*)`, "gi");
  return [...written.matchAll(chain)].flatMap((m) => m[1].match(/[-−–]?\s?\$?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\/\d+)?/g) ?? []);
}

/**
 * provablyDifferent for a question whose parts have an order, reading the names
 * the student gave them: the final answer lists parts as they were written, so
 * "y = 3, x = 2" comes back as "3; 2" and is right for "x = 2; y = 3". With
 * names in the work, parts are swapped only when a name is given another part's
 * value and never its own.
 */
export function partsDiffer(final: string, key: string, written: string): boolean {
  if (!provablyDifferent(final, key, true)) return false;
  if (provablyDifferent(final, key)) return true;
  // Working carried on to the next line: "x = 7 - 6" and then "= 1".
  written = written.replace(/\s*\n\s*=/g, " =");
  const lettered = /\b[a-h]\s*[.)]/i.test(written);
  const parts = splitParts(key).map((part, i) => {
    const name = part.match(/^\s*([a-z][a-z-]*)\s*(?:=|:|is\b)/i)?.[1];
    if (name) return { part, said: numbersNamed(name, written, false) };
    return { part, said: lettered ? numbersNamed("abcdefgh"[i] ?? "a", written, true) : [] };
  });
  const has = (said: string[], part: string) => said.some((v) => !provablyDifferent(v, part));
  if (parts.some((p) => p.said.length))
    return parts.some((p) => !has(p.said, p.part) && parts.some((other) => other !== p && has(p.said, other.part)));
  // Named, but not as the key names them ("area 12, perimeter 14"): no proof.
  const names = [...written.matchAll(/\b(?:([a-z])\s*[=:]|([a-z]{3,})\s*(?:[=:]|is\b)?\s*[-−–$]?\s?\d|([1-9])\)\s)/gi)];
  return new Set(names.map((m) => (m[1] ?? m[2] ?? m[3]).toLowerCase())).size < 2;
}

function provablyDifferentByValue(a: string, b: string): boolean {
  // Part by part when both are multi-part with the same count: a sign flip in
  // the second part ("y=4; (0,-10/3)" for "y=4; (0,10/3)") is a difference,
  // not hidden behind an equal first part.
  const parts = pairedParts(a, b);
  if (parts) return parts.some(([x, y]) => provablyDifferentOne(x, y));
  // Both multi-part with different counts: the parts they share are still
  // compared, so "x=2; y=-3; z=1; 4" against "x=2; y=3; z=1" is caught by its
  // sign even before the count sends it to the teacher.
  if (multiPart(a) && multiPart(b)) {
    const pa = splitParts(a);
    const pb = splitParts(b);
    return pa.slice(0, pb.length).some((x, i) => provablyDifferentOne(x, pb[i]));
  }
  return provablyDifferentOne(a, b);
}

function provablyDifferentOne(a: string, b: string): boolean {
  const br = pairedBrackets(a, b);
  if (br) return br.bracketsDiffer || br.items.some(([x, y]) => itemProvablyDifferent(x, y));
  const ia = inequality(a);
  const ib = inequality(b);
  // A different letter ("t >= 2" for "x >= 2") is not a provable difference
  // in value; the model's verdict and the teacher decide that one.
  if (ia && ib) return ia.v === ib.v && (ia.op !== ib.op || itemProvablyDifferent(ia.rhs, ib.rhs));
  return provablyDifferentSingle(a, b);
}

function provablyDifferentSingle(a: string, b: string): boolean {
  const fa = collapseChain(finalAnswer(a));
  const fb = collapseChain(finalAnswer(b));
  if (!fa || !fb || fa === fb) return false;
  return sameValue(fa, fb) === false;
}

// ---- What a key's label, unit or list hid from the evaluator (gap G14) -----
//
// Each reading below is narrow on purpose: it returns null for anything it
// cannot read with certainty, and null is never a difference. Measured on 14
// Oct 2026 against teacher-confirmed-correct answers, a rule that demanded
// proof of EQUALITY sent 130 of 216 right answers in one class to Unsure;
// these only ever add a proof of DIFFERENCE.

/** Plain text: Unicode minus and dashes as "-", superscripts as ^2/^3, lower case. */
function plain(raw: string): string {
  return powers(spaceFractions(fromLatex(raw)))
    .replace(/\\pm(?![a-zA-Z])/g, "±")
    .replace(/\^\s*\\circ|\\circ|\\degree/g, "°")
    .replace(/\\%/g, "%")
    .replace(/\\\$/g, "$")
    .normalize("NFKC")
    .replace(/\u2044/g, "/")
    .replace(/[−‒–—‐﹣－]/g, "-")
    .replace(/\+\/-|\+-(?=\s*\d)/g, "±")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

/**
 * The answer without the label a key puts in front of it -- "Correct
 * statements:", "Select:", "Answer:", "B.", "(B)", "B)" -- without "the
 * answer is" / "x is" / "x =", and without a closing full stop. These are how
 * a key is written, not part of what the student has to write.
 */
function unlabelled(raw: string): string {
  return plain(raw)
    .replace(/^[a-z][a-z ]{0,40}:\s+/, "")
    .replace(/^\(?[a-e]\)\s+|^[a-e]\.\s+/, "")
    .replace(/^(the )?(final )?(answer|value|solution|result|total) (is|=)\s*/, "")
    .replace(/\.+$/, "")
    .trim();
}

/** One spelling per unit: "centimeters" and "cm" are one unit, "°" and
 * "degrees" are one. Only these are units; any other word is a noun ("30.14
 * years" is a unit, "11,163 people" is not), and a noun is never compared. */
const UNIT_WORDS: Record<string, string> = {
  mm: "mm", millimeter: "mm", millimetre: "mm",
  cm: "cm", centimeter: "cm", centimetre: "cm",
  m: "m", meter: "m", metre: "m",
  km: "km", kilometer: "km", kilometre: "km",
  in: "in", inch: "in", ft: "ft", foot: "ft", feet: "ft", yd: "yd", yard: "yd", mi: "mi", mile: "mi",
  mg: "mg", milligram: "mg", g: "g", gram: "g", kg: "kg", kilogram: "kg",
  lb: "lb", lbs: "lb", pound: "lb", oz: "oz", ounce: "oz", ton: "ton",
  ml: "ml", milliliter: "ml", millilitre: "ml", l: "l", liter: "l", litre: "l",
  gal: "gal", gallon: "gal", qt: "qt", quart: "qt", pint: "pt", cup: "cup",
  s: "s", sec: "s", second: "s", min: "min", minute: "min", h: "h", hr: "h", hour: "h",
  day: "day", week: "week", month: "month", yr: "year", year: "year",
  "°": "°", degree: "°", deg: "°", "°c": "°c", "°f": "°f", rad: "rad", radian: "rad",
  "%": "%", percent: "%", $: "$", dollar: "$", "¢": "¢", cent: "¢",
  unit: "unit", u: "unit", mph: "mi/h",
};

function unitWord(w: string): string | undefined {
  return UNIT_WORDS[w] ?? (w.length > 3 ? (UNIT_WORDS[w.replace(/es$/, "")] ?? UNIT_WORDS[w.replace(/s$/, "")]) : undefined);
}

/** "cm^2", "square centimeters", "sq cm", "km/h", "miles per hour" -> one
 * spelling; "" when the words are not all units (a noun, or nothing). */
function unitOf(words: string): string {
  const r = words.trim();
  if (!r) return "";
  const per = r.split(/\s*\/\s*|\s+per\s+/);
  if (per.length > 2) return "";
  const parts: string[] = [];
  for (const side of per) {
    let power = "";
    let w = side.trim();
    const sq = w.match(/^(square|sq\.?|cubic|cu\.?)\s+(.+)$/);
    if (sq) {
      power = sq[1].startsWith("s") ? "^2" : "^3";
      w = sq[2];
    }
    const pw = w.match(/^(.+?)\s*(?:\^\s*([23])|\s+(squared|cubed))$/);
    if (pw) {
      power = pw[2] ? "^" + pw[2] : pw[3] === "squared" ? "^2" : "^3";
      w = pw[1];
    }
    const u = unitWord(w.trim());
    if (!u) return "";
    parts.push(u + power);
  }
  return parts.join("/");
}

/** Words that make a number part of a sentence or expression, never a lone
 * quantity: "5 more than x", "3 times as many", "2 and 3". */
const NOT_A_QUANTITY = /\b(than|more|less|fewer|times|plus|minus|of|or|and|is|are|was|were|equals?|over|by|to|from|each|not|no|between|remainder|r)\b/;

/** A number with thousands commas, a decimal, a fraction "3/4", or a mixed
 * number "1 1/2". */
const NUMBER = String.raw`\d+ \d+/\d+|(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:/\d+)?|\.\d+`;

function numberValue(text: string): number {
  // Over one denominator, so 1 1/3 is exactly the number 4/3 is. "2 5/3" is
  // not how a mixed number is written: not a number here (NaN).
  const mixed = text.match(/^(\d+) (\d+)\/(\d+)$/);
  if (mixed) {
    const [w, n, d] = mixed.slice(1).map(Number);
    return n < d ? (w * d + n) / d : NaN;
  }
  const [n, d] = text.replace(/,/g, "").split("/");
  return d === undefined ? Number(n) : Number(n) / Number(d);
}

/** `alt`: the other way to read it -- "4!" is 24, or an excited 4. */
type Quantity = { value: number; unit: string; alt?: number };

/**
 * A lone number with what is written round it: "-12 cm³", "$4.50", "-50%",
 * "B. 11,163 people", "about 30.14 years", "x = -3". Null for anything else --
 * an expression, a second number, a sentence -- which this never compares.
 */
function quantity(raw: string): Quantity | null {
  const s = unlabelled(raw)
    .replace(/^[a-z] ?(=|is) ?/, "")
    .replace(/^(about|approximately|approx\.?|around|roughly|≈|~) ?/, "");
  const m = s.match(new RegExp(String.raw`^([-+]?)\s?(\$?)\s?([-+]?)\s?(${NUMBER})(?:\s?(%|°[cf]?|¢))?(?:\s?(.*))?$`));
  if (!m) return null;
  const [, sign1, dollar, sign2, num, symbol, rest = ""] = m;
  if (sign1 && sign2) return null;
  // "10^2 cm", "4!": the number is only the start of the value. Read as 10 it
  // made "10" pass for "10^2" and put "2^3" in Unsure against a key of 8. A
  // whole-number power is worked out here, not left to the evaluator, which
  // cannot compare once a unit is written on one side only.
  let size = numberValue(num);
  let after = rest;
  let alt: number | undefined;
  if (/^\s*[\^!]/.test(rest)) {
    const power = rest.match(/^\s*(?:\^\s*\(?(-?\d+)\)?|(!+))(?![\d^.])\s*(.*)$/);
    if (!power || !/^[\d.,]+$/.test(num)) return null;
    if (power[1]) size = Math.pow(size, Number(power[1]));
    else if (power[2] === "!" && Number.isInteger(size) && size <= 20)
      alt = Array.from({ length: size }, (_, i) => i + 1).reduce((x, y) => x * y, 1);
    after = power[3];
  }
  // "16π cm" is a number too, and not 16.
  const pi = after.match(/^\s*[*·⋅×]?\s*(?:π|pi(?![a-z]))\s*(.*)$/);
  if (pi) {
    if (/^\s*\^/.test(pi[1])) return null;
    size *= Math.PI;
    after = pi[1];
  }
  // "1/x^2", "9·x^2", "2x·x", "9x squared", "6xxx": an expression, not a number
  // and a noun. "km/h" and "m squared" are units.
  // ("$6/hr" and "$12/ticket" stay numbers: only "/3", "/(" and "/x" divide.)
  const over = after.match(/^\s*\/\s*(?:[\d(]|([a-z])(?![a-z]))/);
  if (/^\s*[*·⋅×]/.test(after) || (over && !(over[1] && unitWord(over[1])))) return null;
  const term = after.match(/^([a-z]{1,2})(?:\s*[*·⋅×/]| (?:squared|cubed)\b)/);
  if ((term && !unitWord(term[1])) || (/^([a-z])\1+$/.test(after) && !unitWord(after))) return null;
  // Words only after the number: no digits, operators or brackets.
  if (/[\d=<>+*()[\]±,;:]|(^|\s)-/.test(after.replace(/\^\s*[23]\b/g, "")) || NOT_A_QUANTITY.test(after)) return null;
  // "5x", "5ab": a variable, not a unit.
  const letters = after.match(/^([a-z]{1,2})(?:\s*\^.*)?$/);
  if (letters && !unitWord(letters[1])) return null;
  const sign = sign1 === "-" || sign2 === "-" ? -1 : 1;
  const value = sign * size;
  if (!Number.isFinite(value)) return null;
  const unit = dollar ? "$" : symbol ? (UNIT_WORDS[symbol] ?? symbol) : unitOf(after);
  return { value, unit, ...(alt === undefined ? {} : { alt: sign * alt }) };
}

/** "9x^3", "-x^2": one term in one variable, with its power written. A unit
 * ("9 m^2", "24 u^2") is not a variable, and a power of 0 or less, or a 0 in
 * front, may well be a plain number. */
function variablePower(raw: string): boolean {
  const m = unlabelled(raw).match(/^[-+]?\s?(?!0+(?:\.0*)?\s?[a-z])[\d.,/]*\s?[*·⋅×/]?\s?([a-z])(?:\s?\^\s?\(?[1-9]\d*\)?| squared| cubed)(?: [a-z ]+(?:\^[23])?)?$/);
  return !!m && !unitWord(m[1]);
}

const near = (x: number, y: number) => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(y));

/** "°" on its own says degrees without saying which: it never conflicts with °C, °F or degrees. */
const unitsConflict = (u: string, v: string) =>
  !!u && !!v && u !== v && !((u === "°" && /^°[cf]$/.test(v)) || (v === "°" && /^°[cf]$/.test(u)));

/**
 * Both are a lone number, and either the numbers differ -- the key's unit no
 * longer hides a sign, so "-12" for "12 cm³" is checked the way "-12" for
 * "12" always was -- or both name a unit and the units differ ("12 m" for
 * "12 cm"). A unit or noun written on one side only is not a difference, and
 * "0.5" for "50%" is the same number.
 */
function quantitiesDiffer(qa: Quantity, qb: Quantity): boolean {
  if (unitsConflict(qa.unit, qb.unit)) return true;
  if (near(qa.value, qb.value)) return false;
  // "4!" against a plain number: right as 24 or as an excited 4. Never both ways
  // at once, or "6!" would pass for "3!".
  if (qa.alt !== undefined && qb.alt === undefined && near(qa.alt, qb.value)) return false;
  if (qb.alt !== undefined && qa.alt === undefined && near(qb.alt, qa.value)) return false;
  const pct = (p: Quantity, o: Quantity) => p.unit === "%" && o.unit !== "%" && near(p.value / 100, o.value);
  return !pct(qa, qb) && !pct(qb, qa);
}

/** A quantity's unit for telling a wrong one. "$6/hr" and "6 dollars per hour"
 * are both money, and a millilitre is a cubic centimetre. */
const plainUnit = (q: Quantity | null) => (q?.unit.startsWith("$") ? "$" : q?.unit === "ml" ? "cm^3" : (q?.unit ?? ""));

/** The amounts written in an answer and its working: "3 ft = 36 in" has two,
 * "A = 12 cm², P = 14 cm" too. */
function amounts(s: string): Quantity[] {
  return [s, ...s.split(/=|;|\n|,(?!\d{3}(?!\d))|\band\b/i)].map(quantity).filter((q) => q !== null);
}

/** The wrong unit in one part of an answer, or "" when it names none: the key's
 * own number with another unit. A different number ("1 hour and 30 minutes" for
 * 1.5 hours) is not judged here; the final answer's value is compared elsewhere. */
function wrongUnitIn(written: string, key: string): string {
  const same = amounts(written).flatMap((q) =>
    amounts(key).filter((k) => plainUnit(k) && near(q.value, k.value)).map((k) => ({ unit: q.unit, u: plainUnit(q), ku: plainUnit(k) })),
  );
  // The key's own answer anywhere in what was written settles it.
  if (same.some(({ u, ku }) => u === ku)) return "";
  // Minutes are written "m" too.
  const minutes = (u: string, ku: string) => (u === "m" && ku === "min") || (u === "min" && ku === "m");
  // "8 cm" for "8 units" names the unit the key left open; "8 cm" for "8 square
  // units" does not.
  const open = (u: string, ku: string) => u.startsWith("unit") || ku.startsWith("unit");
  const power = (u: string) => u.match(/\^[23]$/)?.[0] ?? "";
  return (
    same.find(({ u, ku }) => unitsConflict(u, ku) && !minutes(u, ku) && !(open(u, ku) && power(u) === power(ku)))?.unit ?? ""
  );
}

/** The parts of an answer, and the name each gives itself: "(b) 20 cm² (a) 12
 * cm", "A = 5 cm²; P = 12 cm". */
function namedParts(s: string): { text: string; name: string }[] {
  const letters = [...s.matchAll(/\(([a-h])\)/gi)].map((m) => m[1].toLowerCase());
  const texts = s.split(/;|\([a-h]\)/i).map((p) => p.trim()).filter(Boolean);
  return texts.map((text, i) => ({
    text,
    name: letters.length === texts.length ? letters[i] : (text.match(/^([a-z]+)\s*=/i)?.[1] ?? ""),
  }));
}

/** What was written for each part of the key: by name when both sides use the
 * same names, "(b) … (a) …" by its letters, and as written otherwise. */
function byKeyPart(written: string, key: string): [string, string][] | null {
  const pw = namedParts(written);
  const pk = namedParts(key);
  if (pk.length < 2 || pw.length !== pk.length) return null;
  const lettered = pw.map((p) => p.name).sort().join("") === "abcdefgh".slice(0, pw.length);
  const namesOfKey = pk.every((k) => pw.filter((p) => p.name && p.name === k.name).length === 1);
  return pk.map((k, i) => {
    const name = namesOfKey ? k.name : lettered ? "abcdefgh"[i] : "";
    return [(pw.find((p) => name && p.name === name) ?? pw[i]).text, k.text];
  });
}

/**
 * The unit the student wrote when it is not the key's: "m^3" in "12 m³" for
 * "12 cm³", "; cm" when only the second part is wrong, and "" when nothing is.
 * Read from everything written, because the final answer comes back with its
 * units removed. A unit missing on either side is not a difference.
 */
export function wrongUnit(written: string | undefined, key: string | undefined): string {
  if (!written || !key) return "";
  const pairs = byKeyPart(written, key);
  if (!pairs) return wrongUnitIn(written, key);
  const wrong = pairs.map(([p, k]) => wrongUnitIn(p, k));
  return wrong.some(Boolean) ? wrong.join("; ") : "";
}

type Listed = { label: string; value: number };

/**
 * An answer that is only a list of numbers: "x = 3, x = -3", "x = ±3",
 * "2; -3", "7, 14, 21 and 3, 10, 17", "x = 3 or x = -3". ± counts as both
 * values. Null for anything else -- a word, an expression, a unit, a note --
 * and for "2 or 3" with no "x =", which is as often "either is right" as a
 * list of two.
 */
function valueList(raw: string): Listed[] | null {
  const s = unlabelled(raw);
  if (!/\d/.test(s)) return null;
  const items = s.split(/\s*(?:;|,(?!\d{3}(?!\d))|\band\b|\bor\b)\s*/).filter(Boolean);
  const out: Listed[] = [];
  let labelled = 0;
  for (const item of items) {
    const m = item.match(new RegExp(String.raw`^(?:([a-z])\s?=\s?)?(±|[-+]?)\s?(${NUMBER})$`));
    if (!m) return null;
    const [, label = "", sign, num] = m;
    if (label) labelled++;
    const v = numberValue(num);
    if (!Number.isFinite(v)) return null;
    if (sign === "±") out.push({ label, value: v }, { label, value: -v });
    else out.push({ label, value: sign === "-" ? -v : v });
  }
  if (/\bor\b/.test(s) && labelled !== items.length && !s.includes("±")) return null;
  return out;
}

/** Different values, or a different number of them. Compared by label
 * ("x = 2, y = 3" is not "x = 3, y = 2") when both label every value, and
 * in any order otherwise. */
function listsDiffer(a: Listed[], b: Listed[]): boolean {
  if (a.length !== b.length) return true;
  const byLabel = a.every((x) => x.label) && b.every((x) => x.label);
  const key = (x: Listed) => (byLabel ? x.label + ":" : "") + x.value;
  const sort = (l: Listed[]) => [...l].sort((x, y) => (key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0));
  const sa = sort(a);
  const sb = sort(b);
  return sa.some((x, i) => (byLabel && x.label !== sb[i].label) || !near(x.value, sb[i].value));
}
