import { cookies } from "next/headers";
import { z } from "zod";
import { settingsSchema } from "@/lib/settings-schema";
import {
  writingTeacherId,
  resolveOwningTeacher,
  IMPERSONATION_COOKIE,
  guardOrigin,
  apiError,
  HttpError,
  aiConfig,
  authProvider,
  readWorkspace,
  initializeWorkspace,
  updateWorkspace,
  replaceWorkspace,
  deleteAllDocuments,
} from "@/lib/teacher-server";
import { createDemoWorkspace } from "@/lib/teacher-data";
import { withOnboarding } from "@/lib/onboarding";
import { supabaseAdmin } from "@/lib/supabase-admin";
import type { Workspace } from "@/lib/teacher-types";
import { alertClassroomSize } from "@/lib/platform-alerts";
import { nearSizeLimit } from "@/lib/workspace-size";
import { scopesInUse, sharedStandardsInUse } from "@/lib/shared-standards";
import { hasSupabaseConfig } from "@/lib/supabase/server";
import { validSchoolYear } from "@/lib/school-year";
import {
  TOO_LARGE_MESSAGE,
  clampNames,
  parseWorkspaceSave,
  readWorkspaceSave,
} from "@/lib/workspace-body";

// Optional text the relational facade can legitimately store as NULL. The
// facade now coalesces these (see the workspace_json_defaults migration), but
// a workspace saved by an older client, or the ChatGPT Sites blob backend, can
// still carry null or a missing key — and a required z.string() there rejects
// the ENTIRE classroom with one generic message. Accept it and store "".
const optionalText = z
  .string()
  .nullish()
  .transform((value) => value ?? "");

const dataSchema = z.object({
  classes: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        grade: z.number(),
        framework: z.string(),
        // A class that predates the demo-flag fix can omit this entirely.
        demo: z.boolean().nullish().transform((value) => Boolean(value)),
        // How every new test in the class is graded (27 Oct 2026). Absent on
        // a class made before then (lib/grading-mode.ts classGradingMode).
        gradingMode: z.enum(["percentage", "sbg"]).optional(),
      }),
    )
    .min(1)
    .max(30),
  activeClassId: z.string(),
  students: z
    .array(
      z.object({
        id: z.string(),
        classId: z.string(),
        name: z.string(),
        color: optionalText,
        evidence: z.array(
          z.object({
            id: z.string(),
            standard: optionalText,
            score: z.coerce.number().min(0).max(100).catch(0),
            date: z.string(),
            source: optionalText,
            assessmentId: z.string().optional(),
          }),
        ),
        notes: optionalText,
      }),
    )
    .max(3000),
  assessments: z
    .array(
      z
        .object({
          id: z.string(),
          classId: z.string(),
          questions: z.array(z.any()),
          responses: z.array(z.any()),
        })
        .passthrough(),
    )
    .max(300),
  lessons: z.array(z.any()).max(1000),
  resources: z.array(z.any()).max(1000),
  customStandards: z.array(z.any()).max(1000),
  groups: z.array(z.any()).max(300),
  settings: settingsSchema,
});

/** A new teacher's workspace: the demo, in the school year they chose at
 * sign-up (stored on the account as school_year; lib/school-year.ts). */
async function firstWorkspace(id: string): Promise<Workspace> {
  // "new" is what opens the welcome (lib/onboarding.ts). Set only here, so a
  // teacher who already had an account is never sent through it.
  const workspace = withOnboarding(createDemoWorkspace(), "new");
  if (!hasSupabaseConfig()) return workspace;
  try {
    const { data } = await supabaseAdmin().auth.admin.getUserById(id);
    const year = validSchoolYear(data?.user?.user_metadata?.school_year);
    if (year !== null) workspace.settings = { ...workspace.settings, schoolYear: year };
  } catch {
    // No year to read is the current year (teacherSchoolYear), not a failure.
  }
  return workspace;
}

export async function GET() {
  try {
    const identity = await resolveOwningTeacher();
    const id = identity.id;
    let saved = await readWorkspace(id);
    if (!saved) saved = await initializeWorkspace(id, await firstWorkspace(id));
    if (!saved) throw new Error("The classroom could not be initialized.");
    let impersonating: { teacherEmail: string } | null = null;
    if (identity.impersonating) {
      const { data } = await supabaseAdmin().auth.admin.getUserById(id);
      impersonating = { teacherEmail: data?.user?.email ?? "this account" };
    }
    const aiReady = Boolean((await aiConfig()).key);
    // Only the shared standards this classroom uses, and which framework and
    // grade sets that covers (lib/shared-standards.ts).
    const workspace = { ...saved.data, sharedStandards: sharedStandardsInUse(saved.data) };
    const standardScopes = scopesInUse(saved.data);
    // A "view as" session that ran out: this answer is the manager's own
    // classroom and replaces the teacher's on screen, so the cookie that was
    // holding writes off has done its job. Last, once nothing
    // else can fail: a failed load leaves the teacher's classroom on screen.
    if (identity.lapsed) (await cookies()).delete(IMPERSONATION_COOKIE);
    return Response.json(
      {
        workspace,
        standardScopes,
        revision: saved.revision,
        aiReady,
        authProvider: authProvider(),
        impersonating,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  try {
    guardOrigin(request);
    const id = await writingTeacherId();
    // A large classroom arrives gzipped (lib/workspace-body.ts).
    let text: string | null;
    try {
      text = await readWorkspaceSave(request);
    } catch {
      throw new HttpError(400, "That save didn’t arrive in one piece. Please try again.");
    }
    if (text === null) {
      await alertClassroomSize(id, true);
      throw new HttpError(413, TOO_LARGE_MESSAGE);
    }
    const body = parseWorkspaceSave(text) as { workspace?: { sharedStandards?: unknown } } | null;
    // The shared standards library is server-owned: it is sent to the client
    // so the catalog can resolve codes, but sync_workspace never reads it back
    // and a teacher can never change it. Drop it before validating rather than
    // bounding it — an admin unlocking enough grades would otherwise push the
    // echoed array past any cap and fail every teacher's save at once.
    if (body && typeof body === "object" && body.workspace)
      delete body.workspace.sharedStandards;
    const parsed = z
      .object({
        workspace: dataSchema,
        revision: z.number().int().nonnegative(),
      })
      .safeParse(body);
    if (!parsed.success) {
      // Name the offending field. The previous message said only "some
      // classroom information is incomplete", which gave a teacher whose save
      // had started failing nothing at all to act on.
      const issue = parsed.error.issues[0];
      const where = issue?.path.join(".") || "the classroom";
      console.error(
        "Workspace save rejected",
        parsed.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      );
      throw new HttpError(
        400,
        `This classroom couldn’t be saved because “${where}” is missing or invalid. Reload the page to pick up the latest version, then try again.`,
      );
    }
    const workspace = parsed.data.workspace as Workspace;
    // The database caps the length of a title and of student and class names.
    // Clamp them here, once, so no client -- a stale bundle, the blob backend,
    // or a future call site that forgets -- can fail the whole save with one.
    clampNames(workspace);
    const { revision } = parsed.data;
    if (!workspace.classes.some((item) => item.id === workspace.activeClassId))
      throw new HttpError(400, "Please select a classroom.");
    const nextRevision = await updateWorkspace(id, workspace, revision);
    if (nextRevision === null)
      throw new HttpError(
        409,
        "This classroom changed in another tab. Reload to see the latest version before saving.",
      );
    if (nearSizeLimit(text)) await alertClassroomSize(id, false);
    return Response.json({ revision: nextRevision });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    guardOrigin(request);
    const id = await writingTeacherId();
    await deleteAllDocuments(id);
    const workspace = createDemoWorkspace();
    workspace.classes = [
      {
        id: "my-class",
        name: "My classroom",
        grade: 4,
        framework: "California",
        demo: false,
      },
    ];
    workspace.activeClassId = "my-class";
    workspace.students = [];
    workspace.assessments = [];
    await replaceWorkspace(id, workspace);
    return Response.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
