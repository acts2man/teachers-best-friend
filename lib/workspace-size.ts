/**
 * When to tell the operator that a classroom is getting too large to save.
 *
 * Every save sends the whole classroom, and past MAX_WORKSPACE_BYTES
 * (lib/workspace-body.ts) every save that teacher makes is refused. This is the
 * warning before that, while there is still time to act. On a lab copy a 14 MB
 * classroom took about 7 s to save, so it is slow well before it is refused.
 */

/** Two thirds of the limit. At one 10-question test a week in each of five
 * classes of 28, about nine weeks before saves stop. */
export const CLASSROOM_WARN_BYTES = 12_000_000;

export const nearSizeLimit = (json: string): boolean =>
  // A byte count is never less than the character count, nor over three times it.
  json.length > CLASSROOM_WARN_BYTES ||
  (json.length * 3 > CLASSROOM_WARN_BYTES && new TextEncoder().encode(json).length > CLASSROOM_WARN_BYTES);
