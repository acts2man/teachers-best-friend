import { writeWithRetry } from "@/lib/storage-retry";
import { cookies, headers } from "next/headers";
import { HttpError } from "@/lib/http-error";
import {
  impersonationRefusal,
  type GuardedAction,
} from "@/lib/impersonation-guard";
import { countPages, contentHash } from "@/lib/page-count";
import { canonicalHosts, hostGuardEnforced } from "@/lib/canonical-host";

export { HttpError };
import { createClient, hasSupabaseConfig } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { removeTeacherFiles } from "@/lib/teacher-files";
import { removeTeacherFixtures } from "@/lib/regression/fixture-purge";
import type { Assessment, Workspace } from "@/lib/teacher-types";
import { withAssessmentDefaults } from "@/lib/workspace-safety";
import { uploadsNoLongerUsed } from "@/lib/teacher-classes";

type Statement = {
  bind: (...values: unknown[]) => Statement;
  first: <T = Record<string, unknown>>() => Promise<T | null>;
  all: <T = Record<string, unknown>>() => Promise<{ results: T[] }>;
  run: () => Promise<{ meta: { changes: number } }>;
};
type Binding = {
  prepare: (sql: string) => Statement;
  batch: (statements: Statement[]) => Promise<unknown>;
};

type DocumentRecord = {
  id: string;
  ownerId: string;
  name: string;
  objectPath: string;
  mime: string;
  size: number;
  bytes: ArrayBuffer;
};

const DOCUMENT_BUCKET = "teacher-documents";

async function sitesRuntimeEnv() {
  try {
    return (await import("cloudflare:workers")).env;
  } catch {
    throw new HttpError(
      503,
      "Classroom sign-in and storage are not connected on this host yet.",
    );
  }
}

async function sitesDatabase(): Promise<Binding> {
  const env = await sitesRuntimeEnv();
  if (!env.DB) throw new Error("Storage is temporarily unavailable.");
  return env.DB as unknown as Binding;
}

async function sitesBucket() {
  const env = await sitesRuntimeEnv();
  if (!env.BUCKET)
    throw new Error("Document storage is temporarily unavailable.");
  return env.BUCKET;
}

export async function owner() {
  if (hasSupabaseConfig()) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getClaims();
    const id = data?.claims?.sub;
    if (error || !id)
      throw new HttpError(401, "Please sign in to open your classroom.");
    return id;
  }

  await sitesRuntimeEnv();
  const requestHeaders = await headers();
  const id = requestHeaders.get("oai-authenticated-user-id");
  if (!id) throw new HttpError(401, "Please sign in to open your classroom.");
  return id;
}

export function authProvider() {
  return hasSupabaseConfig() ? "supabase" : "chatgpt";
}

// Cookie name shared with app/admin/actions.ts (startImpersonation /
// stopImpersonation) and app/api/impersonation/route.ts (the "who am I
// viewing" check the teacher app banner reads).
export const IMPERSONATION_COOKIE = "tbf_impersonate";

/** How the cookie is set, in both places that start a session. No maxAge on
 * purpose: see assertNotImpersonating(). The 30-minute limit on what can be
 * READ is the database row's expires_at, which no cookie can extend. */
export const impersonationCookie = {
  httpOnly: true,
  sameSite: "lax",
  secure: true,
  path: "/",
} as const;

export type OwningIdentity = {
  id: string;
  impersonating: boolean;
  realId: string;
  /** The cookie is there but its session has ended or expired (the database
   * answered, and said so -- never set when the check itself failed). */
  lapsed?: boolean;
};

/**
 * The teacher id a request should act on. Almost always the signed-in
 * user's own id (owner()); when an app manager has an active "view as"
 * session running (see startImpersonation in lib/impersonation-actions.ts),
 * resolves to the teacher being viewed instead.
 *
 * Only the teacher-facing routes (workspace/scan/uploads/quota) use this
 * (via owningTeacherId(), below). Admin pages and server actions call
 * owner() directly and are never impersonation-aware — /admin access
 * always reflects who is really signed in, so an app manager viewing a
 * non-admin teacher's workspace never loses their own admin access, and
 * impersonating an account never grants that account's admin status
 * either way.
 */
export async function resolveOwningTeacher(): Promise<OwningIdentity> {
  const realId = await owner();
  if (hasSupabaseConfig()) {
    try {
      const cookieStore = await cookies();
      const session = cookieStore.get(IMPERSONATION_COOKIE)?.value;
      if (session) {
        const { data, error } = await createServiceClient().rpc(
          "resolve_impersonation",
          { p_session: session, p_actor: realId },
        );
        if (!error && data)
          return { id: data as string, impersonating: true, realId };
        if (!error) return { id: realId, impersonating: false, realId, lapsed: true };
      }
    } catch {
      // Any failure here just falls through to the real identity below —
      // impersonation is a convenience, never a way to break the app.
    }
  }
  return { id: realId, impersonating: false, realId };
}

export async function owningTeacherId() {
  return (await resolveOwningTeacher()).id;
}

/**
 * Refuses outright while a "view as" session is in play. The one place that
 * knows about the cookie; lib/impersonation-guard.ts holds which actions are
 * refused and what each one says.
 *
 * It tests for the cookie's PRESENCE, not for whether the session still
 * resolves, and that distinction is the whole point. A session expires after
 * 30 minutes. If it lapses while an app manager is mid-view, the browser is
 * still holding the teacher's classroom in memory, but resolveOwningTeacher()
 * has quietly fallen back to the manager's own id — so the next save would
 * write the teacher's students, evidence and assessments into the manager's
 * own account, and sync_workspace would then delete whatever the manager
 * actually owned. Refusing on the cookie means only an explicit "stop
 * viewing", or loading one's own classroom again (GET /api/workspace), which
 * both clear it, can re-enable writing. For that the cookie has to outlive the
 * session: impersonationCookie sets no maxAge. It used to carry the session's
 * own 30 minutes, so the browser dropped it at the moment it began to matter.
 */
export async function assertNotImpersonating(action: GuardedAction) {
  if (!hasSupabaseConfig()) return;
  const cookieStore = await cookies();
  const refusal = impersonationRefusal(
    cookieStore.get(IMPERSONATION_COOKIE)?.value,
    action,
  );
  if (refusal) throw new HttpError(403, refusal);
}

/**
 * The teacher id a WRITE may act on. Viewing another teacher's account is
 * strictly read-only; reads keep using owningTeacherId().
 */
export async function writingTeacherId() {
  await assertNotImpersonating("write");
  return (await resolveOwningTeacher()).id;
}

/**
 * The teacher id a DOWNLOAD may act on.
 *
 * Reads use owningTeacherId(), which resolves to the teacher being viewed --
 * that is the whole point of a view-as session. A download is not a read of
 * that kind. It hands the viewer a file containing every student name and
 * every piece of evidence in the account, the file outlives the session, and
 * nothing about it reaches admin_audit_log: the start of the view is logged,
 * the copy taken during it is not.
 *
 * So downloads refuse on the same cookie writes do. A school asking for a
 * teacher's data goes through GET /api/admin/export/[teacherId], which is
 * gated on is_admin() and writes an audit line naming the admin who took it.
 */
export async function downloadingTeacherId() {
  await assertNotImpersonating("download");
  return (await resolveOwningTeacher()).id;
}

/**
 * Rejects cross-origin writes. Behind Netlify's proxy request.url is an
 * internal address, so the site origin is rebuilt from the forwarded host
 * headers and the ALLOWED_ORIGINS allow-list instead of request.url.
 *
 * This used to add `${forwardedProto}://${forwardedHost}` -- the request's own
 * host -- to the allow-list unconditionally. That was the permalink hole: a
 * stale copy is same-origin with itself, so its own writes always passed. Now
 * the forwarded host is trusted only OUTSIDE production, where the host is
 * legitimately not canonical (deploy previews, branch deploys, localhost) and
 * there is nothing else to match against. In production the canonical host is
 * the only same-origin value, and proxy.ts has already refused a non-canonical
 * host before any route runs -- so this is defence in depth, not the only gate.
 */
export function guardOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return; // same-origin GETs, server-to-server
  const h = request.headers;
  const forwardedHost = h.get("x-forwarded-host") ?? h.get("host");
  const forwardedProto = h.get("x-forwarded-proto") ?? "https";
  const allowed = new Set<string>();
  // Every canonical host (one, or both during a domain switchover).
  for (const c of canonicalHosts()) allowed.add(`https://${c}`);
  // The request's own host is same-origin with itself, which is precisely why
  // it cannot be trusted in production. Outside production there is no canonical
  // host to compare to and the forwarded host is the legitimate one.
  if (!hostGuardEnforced() && forwardedHost)
    allowed.add(`${forwardedProto}://${forwardedHost}`);
  // Explicit allow-list from env, comma-separated, e.g.
  // https://ateachersbestfriend.com,https://www.ateachersbestfriend.com
  for (const o of (process.env.ALLOWED_ORIGINS ?? "").split(","))
    if (o.trim()) allowed.add(o.trim());
  try {
    // request.url is the internal proxy address in production, so this adds
    // nothing there; outside production it is the real dev origin.
    if (!hostGuardEnforced()) allowed.add(new URL(request.url).origin);
  } catch {
    // request.url can be relative or opaque behind a proxy; ignore it.
  }
  if (!allowed.has(origin))
    throw new HttpError(403, "This request could not be verified.");
}

/**
 * The site's own public origin, for building a redirect. Behind Netlify's
 * proxy request.url is an internal address (the same reason guardOrigin
 * cannot trust it), so a redirect resolved against it can point somewhere
 * the browser cannot reach. Prefer the forwarded host, then the first
 * configured origin, and only fall back to request.url.
 */
export function siteUrl(request: Request, path: string) {
  const h = request.headers;
  const forwardedHost = h.get("x-forwarded-host") ?? h.get("host");
  if (forwardedHost) {
    const proto = h.get("x-forwarded-proto") ?? "https";
    return new URL(path, `${proto}://${forwardedHost}`);
  }
  const configured = (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .find(Boolean);
  return new URL(path, configured || request.url);
}

/** What went wrong, safe for a log. A Supabase error is a plain object, so it
 * used to be logged as "unknown". Its code names the fault (57014 is a timeout,
 * PGRST003 a full connection pool). Its message is left out: a constraint
 * message can quote what the teacher typed. */
export function failureLabel(error: unknown): string {
  if (error instanceof Error) return error.name;
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[A-Za-z0-9_]{1,20}$/.test(code)
    ? `database ${code}`
    : "unknown";
}

export function apiError(error: unknown) {
  if (error instanceof HttpError)
    return Response.json({ error: error.message }, { status: error.status });
  console.error(
    "Teacher workspace request failed",
    failureLabel(error),
  );
  return Response.json(
    {
      error:
        "We couldn’t complete that request. Your changes haven’t been discarded. Please try again.",
    },
    { status: 503 },
  );
}

export async function aiConfig() {
  if (hasSupabaseConfig()) {
    return {
      key: process.env.OPENAI_API_KEY || "",
      model: process.env.OPENAI_MODEL || "gpt-5.6-luna",
    };
  }
  const env = (await sitesRuntimeEnv()) as unknown as Record<string, string>;
  return {
    key: env.OPENAI_API_KEY || "",
    model: env.OPENAI_MODEL || "gpt-5.6-luna",
  };
}

const RPC_FAILURE_MESSAGE =
  "We couldn’t complete that request. Your changes haven’t been discarded. Please try again.";

function rpcFailure(name: string, error: { code?: string; message: string }) {
  console.error(
    `Workspace RPC ${name} failed`,
    error.code ?? "",
    error.message,
  );
  // A known constraint tells the teacher exactly what to change. Without this,
  // a violation surfaced as the generic "we couldn't complete that request",
  // which is what a teacher saw when a 273-char AI title tripped
  // assessments_title_check -- true, unactionable, and indistinguishable from
  // an outage. Postgres check-violation is 23514.
  const message = error.message ?? "";
  if (error.code === "23514" && message.includes("assessments_title_check"))
    return new HttpError(
      400,
      "An assessment name must be 200 characters or fewer. Please shorten it and try again.",
    );
  return new HttpError(500, RPC_FAILURE_MESSAGE);
}

/**
 * Reads the workspace revision counter. This never touches the JSON blob:
 * the relational facade (get_workspace_json / sync_workspace) owns the
 * document, and the row only supplies the optimistic-concurrency revision.
 */
async function workspaceRevision(id: string) {
  const { data, error } = await createServiceClient()
    .from("teacher_workspaces")
    .select("revision")
    .eq("owner_id", id)
    .maybeSingle();
  if (error) throw error;
  return data ? Number(data.revision) : null;
}

/**
 * Writes the full workspace through the sync_workspace RPC. There is no
 * fallback to the blob: if the RPC fails the request fails with a 500.
 */
async function syncWorkspace(id: string, workspace: Workspace) {
  const { error } = await createServiceClient().rpc("sync_workspace", {
    p_teacher: id,
    p_data: workspace,
  });
  if (error) throw rpcFailure("sync_workspace", error);
}

/**
 * One atomic save: sync_workspace_if_revision locks the teacher_workspaces
 * row, compares the revision and runs sync_workspace in one transaction
 * (supabase/migrations/20261014051245_atomic_workspace_revision.sql; gap G4).
 * Returns the new revision, or null when the revision is stale or there is no
 * row. Any error -- a missing function included -- fails the save
 * with a 500: there is no non-atomic fallback any more (confirmed applied and
 * in use on production, 14 Oct 2026).
 */
async function syncWorkspaceIfRevision(
  id: string,
  workspace: Workspace,
  revision: number,
): Promise<number | null> {
  const { data, error } = await createServiceClient().rpc(
    "sync_workspace_if_revision",
    { p_teacher: id, p_data: workspace, p_expected_revision: revision },
  );
  if (!error) return data === null || data === undefined ? null : Number(data);
  throw rpcFailure("sync_workspace_if_revision", error);
}

function numeric(value: unknown) {
  if (typeof value === "number") return value;
  if (
    typeof value === "string" &&
    value.trim() !== "" &&
    !Number.isNaN(Number(value))
  )
    return Number(value);
  return value;
}

/**
 * get_workspace_json stores grade as text and strips false booleans, while
 * the client (and the PUT schema) expect the blob's numeric grade and an
 * explicit demo flag. Coerce those fields so the JSON the client receives
 * keeps the same shape it always had.
 */
// The relational facade's standards row only carries code/title/subject/
// grade/domain/cluster/wording/framework — it never stored the AI-enriched
// fields (skills, prerequisites, next, vocabulary, misconception, example,
// dok, source) sync_workspace's custom-standards insert doesn't persist
// them either. The client's Standard type treats all of those as required
// (e.g. StandardsView does `s.skills.length`), so a standard coming back
// from the database without defaults crashes the Standards page the
// moment it renders one. Fill in safe fallbacks here, once, for both
// customStandards and sharedStandards.
function normalizeStandard(item: Record<string, unknown>) {
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    ...item,
    grade: numeric(item.grade),
    summary: item.summary ?? item.wording ?? "",
    skills: arr(item.skills),
    prerequisites: arr(item.prerequisites),
    next: arr(item.next),
    vocabulary: arr(item.vocabulary),
    misconception:
      item.misconception ??
      "Use the student’s written reasoning to identify the step that needs support.",
    example: item.example ?? "Choose a task that directly demonstrates this standard.",
    dok: typeof item.dok === "number" ? item.dok : 2,
    source: item.source ?? "",
  };
}

export function normalizeWorkspace(data: Workspace): Workspace {
  const record = data as unknown as Record<string, unknown>;
  const list = (key: string) =>
    Array.isArray(record[key])
      ? (record[key] as Record<string, unknown>[])
      : [];
  const settings = (record.settings ?? {}) as Partial<Workspace["settings"]>;
  return {
    ...data,
    classes: list("classes").map((item) => ({
      ...item,
      grade: numeric(item.grade),
      demo: Boolean(item.demo),
    })),
    assessments: list("assessments").map((item) =>
      withAssessmentDefaults({ ...item, grade: numeric(item.grade) } as unknown as Assessment),
    ),
    // The relational facade returns an empty student note as null, but the
    // client and the save schema treat notes as a plain string. Coerce it so a
    // teacher can always save their classroom.
    students: list("students").map((item) => ({
      ...item,
      notes: typeof item.notes === "string" ? item.notes : "",
    })),
    customStandards: list("customStandards").map(normalizeStandard),
    sharedStandards: list("sharedStandards").map(normalizeStandard),
    settings: {
      ...settings,
      teacherName: settings.teacherName ?? "",
      school: settings.school ?? "",
      reduceMotion: Boolean(settings.reduceMotion),
    },
  } as Workspace;
}

export async function readWorkspace(id: string) {
  if (hasSupabaseConfig()) {
    // Revision first: a save landing between the two reads then surfaces as
    // a 409 on the next PUT instead of silently overwriting newer data.
    const revision = await workspaceRevision(id);
    if (revision === null) return null;
    const { data, error } = await createServiceClient().rpc(
      "get_workspace_json",
      { p_teacher: id },
    );
    if (error) throw rpcFailure("get_workspace_json", error);
    return { data: normalizeWorkspace(data as Workspace), revision };
  }

  const row = await (await sitesDatabase())
    .prepare("SELECT data,revision FROM teacher_workspaces WHERE owner_id=?")
    .bind(id)
    .first<{ data: string; revision: number }>();
  return row ? { data: JSON.parse(row.data), revision: row.revision } : null;
}

export async function initializeWorkspace(id: string, workspace: Workspace) {
  if (hasSupabaseConfig()) {
    await syncWorkspace(id, workspace);
    return readWorkspace(id);
  }

  const db = await sitesDatabase();
  await db
    .prepare(
      "INSERT OR IGNORE INTO teacher_workspaces (owner_id,data,revision,updated_at) VALUES (?,?,0,?)",
    )
    .bind(id, JSON.stringify(workspace), new Date().toISOString())
    .run();
  return readWorkspace(id);
}

export async function updateWorkspace(
  id: string,
  workspace: Workspace,
  revision: number,
) {
  if (hasSupabaseConfig()) {
    // Gap G4 / rule R7: the revision check and the write are ONE step, made
    // under a row lock -- two saves carrying the same revision can no longer
    // both pass.
    return syncWorkspaceIfRevision(id, workspace, revision);
  }

  const result = await (await sitesDatabase())
    .prepare(
      "UPDATE teacher_workspaces SET data=?,revision=revision+1,updated_at=? WHERE owner_id=? AND revision=?",
    )
    .bind(JSON.stringify(workspace), new Date().toISOString(), id, revision)
    .run();
  return result.meta.changes ? revision + 1 : null;
}

export async function replaceWorkspace(id: string, workspace: Workspace) {
  if (hasSupabaseConfig()) {
    // Lock-first, like updateWorkspace: a direct sync_workspace touches the
    // child tables first and the workspace row last, the opposite order from
    // sync_workspace_if_revision, so the two running together for one teacher
    // can deadlock. The reset is unconditional, so it carries the revision it
    // just read; if a save lands in between, it reads again once. It syncs
    // directly only with no row yet.
    // Losing twice is a retryable 409, never an unlocked sync: that would
    // re-open the deadlock and could let a concurrently saved student survive
    // the reset.
    for (let attempt = 0; attempt < 2; attempt++) {
      const current = await workspaceRevision(id);
      if (current === null) break;
      const saved = await syncWorkspaceIfRevision(id, workspace, current);
      if (saved !== null) return;
      if (attempt === 1)
        throw new HttpError(
          409,
          "Your classroom changed while it was being reset. Try again.",
        );
    }
    await syncWorkspace(id, workspace);
    return;
  }

  await (await sitesDatabase())
    .prepare(
      "UPDATE teacher_workspaces SET data=?,revision=revision+1,updated_at=? WHERE owner_id=?",
    )
    .bind(JSON.stringify(workspace), new Date().toISOString(), id)
    .run();
}

export async function saveDocument(
  ownerId: string,
  id: string,
  file: File,
  bytes: ArrayBuffer,
) {
  const objectPath = `${ownerId}/${id}`;
  // Before the file is stored, not after: a PDF that cannot be parsed is
  // rejected here, so nothing lands in the bucket that the ledger cannot price.
  const [pageCount, sha256] = await Promise.all([
    countPages(file.type, bytes),
    contentHash(bytes),
  ]);
  if (hasSupabaseConfig()) {
    // The server's own key, not the teacher's login: the database refuses an
    // upload from a login (20261222040000), because one could record any page
    // count it liked. ownerId comes from writingTeacherId(), never the request.
    const supabase = createServiceClient();
    // A storage 5xx or a lost answer is tried again (lib/storage-retry.ts);
    // the row below is inserted once, after the bytes are stored.
    await writeWithRetry(() =>
      supabase.storage
        .from(DOCUMENT_BUCKET)
        .upload(objectPath, bytes, { contentType: file.type, upsert: false }),
    );
    const { data: inserted, error: rowError } = await supabase.from("teacher_uploads").insert({
      id,
      owner_id: ownerId,
      name: file.name.slice(0, 180),
      object_path: objectPath,
      mime: file.type,
      size: file.size,
      // Both worked out from the bytes on this side of the wire. See
      // lib/page-count.ts: page count is what the teacher is charged, and the
      // hash is what stops the same page being charged twice.
      page_count: pageCount,
      content_sha256: sha256,
      created_at: new Date().toISOString(),
    }).select("id");
    if (rowError) {
      await supabase.storage.from(DOCUMENT_BUCKET).remove([objectPath]);
      // One live row per owner + content (20261027214638): a retried POST,
      // or the same bytes uploaded again, finds the row already there. Reuse
      // it -- the copy just stored is removed above -- instead of failing.
      if (rowError.code === "23505") {
        const existing = await findUploadByHash(ownerId, sha256);
        if (existing) return { id: existing.id, pageCount: existing.pages, sha256 };
      }
      throw rowError;
    }
    // The database already had a live row for these exact bytes and reused it
    // instead of inserting (trigger teacher_uploads_reuse_live_row): drop the
    // copy just stored and answer with that row.
    if (Array.isArray(inserted) && inserted.length === 0) {
      await supabase.storage.from(DOCUMENT_BUCKET).remove([objectPath]);
      const existing = await findUploadByHash(ownerId, sha256);
      if (existing) return { id: existing.id, pageCount: existing.pages, sha256 };
      throw new Error("The upload could not be saved. Please try again.");
    }
    return { id, pageCount, sha256 };
  }

  const bucket = await sitesBucket();
  await bucket.put(objectPath, bytes, {
    httpMetadata: { contentType: file.type },
  });
  try {
    await (await sitesDatabase())
      .prepare(
        "INSERT INTO teacher_uploads (id,owner_id,name,object_key,mime,size,created_at) VALUES (?,?,?,?,?,?,?)",
      )
      // No page_count or content_sha256 here: the Sites host has no plans and
      // no ledger, so there is nothing to meter and no column to put them in.
      .bind(
        id,
        ownerId,
        file.name.slice(0, 180),
        objectPath,
        file.type,
        file.size,
        new Date().toISOString(),
      )
      .run();
  } catch (error) {
    await bucket.delete(objectPath);
    throw error;
  }
  return { id, pageCount, sha256 };
}

export async function readDocument(
  ownerId: string,
  id: string,
): Promise<DocumentRecord | null> {
  if (hasSupabaseConfig()) {
    const supabase = await createClient();
    const { data: row, error } = await supabase
      .from("teacher_uploads")
      .select("id, owner_id, name, object_path, mime, size")
      .eq("id", id)
      .eq("owner_id", ownerId)
      .maybeSingle();
    if (error) throw error;
    if (!row) return null;
    const { data: object, error: objectError } = await supabase.storage
      .from(DOCUMENT_BUCKET)
      .download(row.object_path);
    if (objectError || !object) return null;
    return {
      id: row.id,
      ownerId: row.owner_id,
      name: row.name,
      objectPath: row.object_path,
      mime: row.mime,
      size: row.size,
      bytes: await object.arrayBuffer(),
    };
  }

  const row = await (await sitesDatabase())
    .prepare(
      "SELECT id,owner_id,name,object_key,mime,size FROM teacher_uploads WHERE id=? AND owner_id=?",
    )
    .bind(id, ownerId)
    .first<{
      id: string;
      owner_id: string;
      name: string;
      object_key: string;
      mime: string;
      size: number;
    }>();
  if (!row) return null;
  const object = await (await sitesBucket()).get(row.object_key);
  if (!object) return null;
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    objectPath: row.object_key,
    mime: row.mime,
    size: row.size,
    bytes: await object.arrayBuffer(),
  };
}

/**
 * Finds a teacher's already-stored upload by the hash of its content, so a
 * client whose upload reply was lost in transit can recover the record its own
 * file produced instead of failing or uploading a duplicate. Returns the most
 * recent match, or null when there is none. The Sites host does not hash
 * uploads (no ledger, no column), so recovery is a Supabase-host feature and
 * returns null there.
 */
export async function findUploadByHash(
  ownerId: string,
  sha256: string,
): Promise<{ id: string; name: string; size: number; mime: string; pages: number } | null> {
  if (!hasSupabaseConfig()) return null;
  const supabase = await createClient();
  const lookup = (skipSuperseded: boolean) => {
    let q = supabase
      .from("teacher_uploads")
      .select("id, name, size, mime, page_count")
      .eq("owner_id", ownerId)
      .eq("content_sha256", sha256)
      // Never a photo the nightly purge has deleted: its row stays for the
      // ledger, but the file is gone, so reusing it would hand the teacher a
      // page with nothing behind it.
      .is("purged_at", null);
    // Nor an older duplicate marked superseded by the one-row-per-hash
    // migration (20261027214638): the live row is the one to reuse.
    if (skipSuperseded) q = q.is("superseded_by", null);
    return q.order("created_at", { ascending: false }).limit(1).maybeSingle();
  };
  let { data: row, error } = await lookup(true);
  // Before that migration is applied the column does not exist (42703); every
  // row is then live, so the lookup without it is the same answer.
  if (error?.code === "42703") ({ data: row, error } = await lookup(false));
  if (error) throw error;
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    size: row.size,
    mime: row.mime,
    pages: Number(row.page_count) || 1,
  };
}

/** Why an upload is still in use: the saved workspace holds it, or a class
 * scan in progress mentions it. `leftover`: every scan that mentions it is
 * for a test the DATABASE holds as archived (deleted), so nothing can come
 * back to that scan -- the caller may clear those sessions and ask again.
 * Never a test merely missing from the saved workspace: that is also a new
 * test not saved yet, or one another device has not saved (review of #189).
 * (sync_workspace deletes a removed test's row outright, so today no test is
 * archived and this is never true: a scan keeping a file is reported to the
 * teacher, and a deleted test's own scan is cleared when it is deleted.) */
export type UploadUse =
  | { by: "workspace" }
  | { by: "scan"; assessmentIds: string[]; leftover: boolean };

/**
 * Which of `ids` anything the teacher has still uses: an assessment (its
 * pages, answer key, students' work or an answer's crop), a class's resource,
 * or a class scan in progress that has not expired. One upload row now
 * serves every identical file (migration 20261027214638), so deleting a file
 * one place stops using can take it from another; DELETE /api/uploads
 * refuses (409) while one is in use, whatever the caller checked. Reads the
 * saved workspace once and the scan sessions once for the whole list (#187
 * review: not once per photo). Every delete in the app happens after the save
 * that stops using the file. An id not in the result is free to delete.
 */
export async function uploadsStillReferenced(ownerId: string, ids: string[]): Promise<Map<string, UploadUse>> {
  const out = new Map<string, UploadUse>();
  if (!ids.length) return out;
  const saved = await readWorkspace(ownerId);
  if (saved) {
    const free = new Set(uploadsNoLongerUsed(saved.data, ids));
    for (const id of ids) if (!free.has(id)) out.set(id, { by: "workspace" });
  }
  const rest = ids.filter((id) => !out.has(id));
  if (!rest.length || !hasSupabaseConfig()) return out;
  const { data, error } = await createServiceClient()
    .from("class_scan_sessions")
    .select("assessment_id, state")
    .eq("teacher_id", ownerId)
    // An expired session is gone as far as the app is concerned (the scan
    // route ignores it and the nightly job deletes it): it keeps nothing.
    .gt("expires_at", new Date().toISOString());
  if (error) throw error;
  // Upload ids are UUIDs, so a mention anywhere in a session's pages is that file.
  const sessions = (data ?? []).map((row) => ({
    assessmentId: String(row.assessment_id),
    text: JSON.stringify(row.state ?? null),
  }));
  const using = new Map<string, string[]>();
  for (const id of rest) {
    const by = sessions.filter((x) => x.text.includes(id)).map((x) => x.assessmentId);
    if (by.length) using.set(id, by);
  }
  if (!using.size) return out;
  // Which of those scans' tests the database holds as archived: one read.
  const { data: rows, error: testsError } = await createServiceClient()
    .from("assessments")
    .select("legacy_id, archived_at")
    .eq("teacher_id", ownerId)
    .in("legacy_id", [...new Set([...using.values()].flat())]);
  if (testsError) throw testsError;
  const archived = new Set((rows ?? []).filter((r) => r.archived_at).map((r) => String(r.legacy_id)));
  for (const [id, by] of using)
    out.set(id, { by: "scan", assessmentIds: by, leftover: by.every((t) => archived.has(t)) });
  return out;
}

/** Whether one upload is still in use (see uploadsStillReferenced). */
export async function uploadStillReferenced(ownerId: string, id: string): Promise<boolean> {
  return (await uploadsStillReferenced(ownerId, [id])).has(id);
}

export async function deleteDocument(ownerId: string, id: string) {
  if (hasSupabaseConfig()) {
    const supabase = await createClient();
    const { data: row, error } = await supabase
      .from("teacher_uploads")
      .select("object_path")
      .eq("id", id)
      .eq("owner_id", ownerId)
      .maybeSingle();
    if (error) throw error;
    if (!row) return false;
    const { error: objectError } = await supabase.storage
      .from(DOCUMENT_BUCKET)
      .remove([row.object_path]);
    if (objectError) throw objectError;
    const { error: deleteError } = await supabase
      .from("teacher_uploads")
      .delete()
      .eq("id", id)
      .eq("owner_id", ownerId);
    if (deleteError) throw deleteError;
    return true;
  }

  const db = await sitesDatabase();
  const row = await db
    .prepare("SELECT object_key FROM teacher_uploads WHERE id=? AND owner_id=?")
    .bind(id, ownerId)
    .first<{ object_key: string }>();
  if (!row) return false;
  await (await sitesBucket()).delete(row.object_key);
  await db
    .prepare("DELETE FROM teacher_uploads WHERE id=? AND owner_id=?")
    .bind(id, ownerId)
    .run();
  return true;
}

export async function deleteAllDocuments(ownerId: string) {
  if (hasSupabaseConfig()) {
    // First any copies kept as regression test fixtures, with the agreement
    // that allowed them: "delete my data" has to mean these too, as full
    // account deletion already did (#124 review). First, so a failure here
    // leaves the account as it was, to be retried -- not with its documents
    // gone and fixture copies of the same photos still kept (#128 round 3).
    await removeTeacherFixtures(createServiceClient(), ownerId, { revokeConsent: true });
    const supabase = await createClient();
    const { data: rows, error } = await supabase
      .from("teacher_uploads")
      .select("object_path")
      .eq("owner_id", ownerId);
    if (error) throw error;
    // The folder, not just the rows: the select above stops at 1,000 rows, and
    // a file whose row was never written has none (lib/teacher-files.ts).
    await removeTeacherFiles(
      supabase.storage.from(DOCUMENT_BUCKET),
      ownerId,
      (rows || []).map((row) => row.object_path),
    );
    const { error: deleteError } = await supabase
      .from("teacher_uploads")
      .delete()
      .eq("owner_id", ownerId);
    if (deleteError) throw deleteError;
    return;
  }

  const db = await sitesDatabase();
  const rows = await db
    .prepare("SELECT object_key FROM teacher_uploads WHERE owner_id=?")
    .bind(ownerId)
    .all<{ object_key: string }>();
  const bucket = await sitesBucket();
  for (const row of rows.results) await bucket.delete(row.object_key);
  await db
    .prepare("DELETE FROM teacher_uploads WHERE owner_id=?")
    .bind(ownerId)
    .run();
}
