/**
 * How a workspace travels from the browser to PUT /api/workspace, and what is
 * tidied on the way in. Shared by the client (packWorkspaceSave) and the route
 * (readWorkspaceSave, cleanWorkspaceText, clampNames) so the two cannot drift.
 *
 * Every save sends the whole classroom (docs/system-map.md, rule R1), so the
 * request grows with every test a teacher grades. It was refused at 3.5M
 * characters, which 150 students reach on their fifth 10-question test, and
 * from then on EVERY save failed. Large saves are now gzipped -- a classroom is
 * repetitive and packs to a small fraction -- because the host refuses a
 * request body over about 4.5 MB whatever this code allows.
 */

/** The most a classroom may be once unpacked. Not raised further on purpose:
 * the same classroom has to come back through GET, and the host stops a
 * response at 20 MB. */
export const MAX_WORKSPACE_BYTES = 18_000_000;

/** Below this a save is sent as plain JSON, as it always was. */
export const PACK_ABOVE_CHARS = 500_000;

/** Our own header, not Content-Encoding: a proxy is free to act on that one. */
export const PACKED_HEADER = "x-workspace-packed";

export const TOO_LARGE_MESSAGE =
  "This classroom has grown too large to save. Your last change was not saved. Please contact support and we’ll help you make room.";

/** The fetch() headers and body for a save. */
export async function packWorkspaceSave(
  workspace: object,
  revision: number,
): Promise<{ headers: Record<string, string>; body: string | ArrayBuffer }> {
  // The shared standards library is the server's own and is dropped there;
  // sending it back only costs a teacher upload time.
  const json = JSON.stringify({ workspace: { ...workspace, sharedStandards: undefined }, revision });
  const plain = { headers: { "Content-Type": "application/json" }, body: json };
  if (json.length < PACK_ABOVE_CHARS || typeof CompressionStream === "undefined") return plain;
  try {
    const packed = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
    return {
      headers: { "Content-Type": "application/octet-stream", [PACKED_HEADER]: "gzip" },
      body: await new Response(packed).arrayBuffer(),
    };
  } catch {
    return plain;
  }
}

/** The save as JSON text, or null when it is larger than a classroom may be.
 * Stops unpacking at the limit, so a small request cannot expand without end.
 * Throws when a packed body is not valid gzip. */
export async function readWorkspaceSave(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const stream: ReadableStream<Uint8Array> =
    request.headers.get(PACKED_HEADER) === "gzip"
      ? request.body.pipeThrough(new DecompressionStream("gzip") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)
      : request.body;
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > MAX_WORKSPACE_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/**
 * Parses a save, removing the two things Postgres will not store in text: the
 * NUL character, and half of a surrogate pair (an emoji cut in two). The AI can
 * put either in an answer it reads, and one of them anywhere failed the save of
 * the whole classroom, every time, with nothing to tell the teacher why.
 */
export function parseWorkspaceSave(text: string): unknown {
  // JSON.stringify writes both as \u escapes, so text without one needs no walk.
  if (!/\\u(?:0000|d[89a-f])/i.test(text)) return JSON.parse(text);
  return JSON.parse(text, (_key, value) =>
    typeof value === "string"
      ? value
          .replace(/\u0000/g, "")
          // Whole pairs are kept, halves dropped. (Not a lookbehind: older iPads
          // cannot parse one, and this file is in the browser bundle.)
          .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (m) => (m.length === 2 ? m : ""))
      : value,
  );
}

/** The database's own limits (students_display_label_check, classes_name_check,
 * assessments_title_check). */
export const STUDENT_NAME_LIMIT = 60;
export const CLASS_NAME_LIMIT = 120;
export const TITLE_LIMIT = 200;

/** Cuts to a number of whole characters, never through the middle of one. */
export function clampText(value: string, limit: number): string {
  return value.length <= limit ? value : Array.from(value).slice(0, limit).join("");
}

/** A name or title is never allowed to be the reason a classroom cannot be
 * saved, whichever screen it came from. */
export function clampNames(workspace: {
  classes: { name: string }[];
  students: { name: string }[];
  assessments: { title?: unknown }[];
}): void {
  for (const c of workspace.classes) c.name = clampText(c.name, CLASS_NAME_LIMIT);
  for (const s of workspace.students) s.name = clampText(s.name, STUDENT_NAME_LIMIT);
  for (const a of workspace.assessments)
    if (typeof a.title === "string") a.title = clampText(a.title, TITLE_LIMIT);
}
