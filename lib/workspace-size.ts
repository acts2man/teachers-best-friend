/**
 * How big one teacher's classroom may be in a single save.
 *
 * Every save sends the whole classroom, and every open downloads it, so it has
 * to fit through the host in one piece. Netlify's documented limit for a
 * buffered function is 6 MB each way. Before 22 Dec 2026 the app stopped at
 * 3.5 MB (about 26 graded class sets of 28 students), counted the shared
 * standards library the browser echoed back as part of it, and told nobody.
 * That a save this large passes the live host is not proven: only smaller ones
 * have been sent to it. If the host refuses first, the warning below still
 * went out at 3.5 MB.
 *
 * Sizes here are bytes of the classroom itself, without the shared library.
 */
import type { Workspace } from "@/lib/teacher-types";

/** Refuse above this. Leaves 0.75 MB under the host's 6 MB for the shared
 * library that travels with a download (0.21 MB on production, 22 Dec 2026). */
export const CLASSROOM_MAX_BYTES = 5_250_000;
/** Tell the operator above this, while there is still time to act: at one test
 * a week in each of five classes, about two weeks before the limit. */
export const CLASSROOM_WARN_BYTES = 3_500_000;

/** The classroom as a save sends it. The shared standards library belongs to
 * the server, which ignores any copy it is sent (app/api/workspace PUT), so
 * uploading it only spends the teacher's connection and the size limit. */
export function workspaceForSave(workspace: Workspace): Omit<Workspace, "sharedStandards"> {
  const { sharedStandards: _server, ...rest } = workspace;
  void _server;
  return rest;
}

export type ClassroomSize = "ok" | "near" | "over";

export function classroomSize(bytes: number): ClassroomSize {
  if (bytes > CLASSROOM_MAX_BYTES) return "over";
  return bytes > CLASSROOM_WARN_BYTES ? "near" : "ok";
}

export const byteLength = (text: string) => new TextEncoder().encode(text).length;
