import "server-only";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * Telling an operator about something no teacher can fix.
 *
 * There is no Sentry yet. Until there is, these go to a table and a banner on
 * the admin dashboard, because the alternative is what already happened once:
 * a condition affecting every teacher at the same time, visible only in logs
 * nobody was reading, found out about from a teacher's message.
 *
 * Every alert in the app goes through this module, so adding Sentry later is
 * an edit here rather than a hunt through the routes.
 */

export type AlertKind =
  | "out_of_credit"
  | "platform_cost_cap"
  | "teacher_cost_cap"
  | "teacher_burst_cap"
  | "classroom_size"
  | "spend_check_failed";

/**
 * Files an alert. Never throws; false when it could not be filed.
 *
 * An alert is a message about a failure; if it fails in turn, that must not
 * take down the request that was trying to report it. The worst case is a
 * missing banner, which is where we already were.
 *
 * `dedupeKey` collapses a repeating condition to one row. Without it, a
 * teacher who hits their daily cap at nine in the morning files an alert every
 * time they press Grade for the rest of the day, and the banner that was meant
 * to make one problem visible hides the rest.
 */
export async function recordAlert(
  kind: AlertKind,
  message: string,
  detail?: Record<string, unknown>,
  dedupeKey?: string,
): Promise<boolean> {
  let filed = false;
  try {
    const { error } = await createServiceClient().rpc("record_platform_alert", {
      p_kind: kind,
      p_message: message,
      p_detail: detail ?? null,
      p_dedupe_key: dedupeKey ?? null,
    });
    if (error) console.error("record_platform_alert failed", error.message);
    else filed = true;
  } catch (e) {
    console.error(
      "record_platform_alert threw",
      e instanceof Error ? e.message : String(e),
    );
  }
  // Also to the platform log, which is where an operator looks first and the
  // only place this shows up if the database is the thing that is broken.
  console.error(`PLATFORM ALERT [${kind}] ${message}`);
  return filed;
}

/** Today, in the timezone the caps are measured in. Keeps dedupe keys aligned with them. */
function pacificDay(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * The AI account has no credit left.
 *
 * The loudest thing in here. It is not one teacher's problem: every scan on
 * the platform fails the same way until someone adds funds, and nothing in the
 * app can recover on its own. Deduped per day so a busy morning files one
 * alert rather than hundreds.
 */
export async function alertOutOfCredit(detail: string): Promise<void> {
  await recordAlert(
    "out_of_credit",
    "The OpenAI account is out of credit. Every scan is failing until it is topped up.",
    { provider_detail: detail.slice(0, 500) },
    `out_of_credit:${pacificDay()}`,
  );
}

/** Everyone is paused because today's total spend hit its ceiling. */
export async function alertPlatformCap(
  cap: number,
  spent: number,
): Promise<void> {
  await recordAlert(
    "platform_cost_cap",
    `Today's platform AI spend reached its $${cap.toFixed(2)} ceiling. All scans are paused until midnight Pacific.`,
    { cap_usd: cap, spent_usd: spent },
    `platform_cost_cap:${pacificDay()}`,
  );
}

/**
 * One teacher reached their own daily ceiling.
 *
 * Far less serious -- it stops one person, not the platform -- but worth
 * seeing, because at these limits it means either a genuinely huge day or
 * something looping. One per teacher per day.
 */
export async function alertTeacherCap(
  teacherId: string,
  cap: number,
  spent: number,
): Promise<void> {
  await recordAlert(
    "teacher_cost_cap",
    `A teacher reached their $${cap.toFixed(2)} daily safety limit.`,
    { teacher_id: teacherId, cap_usd: cap, spent_usd: spent },
    `teacher_cost_cap:${teacherId}:${pacificDay()}`,
  );
}

/**
 * The check on the daily money ceilings gave no answer, so a run was refused
 * (lib/spend-gate.ts). If it goes on, nobody can grade.
 */
export async function alertSpendCheckFailed(code: string): Promise<void> {
  await recordAlert(
    "spend_check_failed",
    "The daily spending check could not be read, so an AI run was refused. If this goes on, no teacher can grade.",
    { code },
    // By the hour, not the day: a fault that comes back after the alert was
    // acknowledged must show again.
    `spend_check_failed:${new Date().toISOString().slice(0, 13)}`,
  );
}

/**
 * A teacher hit the burst cap: 20 analyses running at once (scans_in_flight_cap,
 * migration 20261215200000). The app itself runs at most 7, so this means
 * several tabs or devices at once, a client stuck in a loop, or someone
 * scripting the API. Deduped per teacher per day.
 */
export async function alertTeacherBurst(teacherId: string, detail: string): Promise<void> {
  await recordAlert(
    "teacher_burst_cap",
    "A teacher had 20 analyses running at once and a new one was refused.",
    { teacher_id: teacherId, detail },
    `teacher_burst_cap:${teacherId}:${pacificDay()}`,
  );
}

const SIZE_ALERT_WAIT_MS = 2_000;

/** Dedupe keys this instance has already filed. A large classroom saves many
 * times an hour, and each save would otherwise ask the database again. */
const sizeAlertsFiled = new Set<string>();

/**
 * A classroom is close to, or past, the most one save can carry
 * (lib/workspace-size.ts). Past it, EVERY save that teacher makes is refused,
 * so this is filed while there is still room: once per teacher per month, and
 * once per day after saves start being refused.
 */
export async function alertClassroomSize(
  teacherId: string,
  refused: boolean,
): Promise<void> {
  const day = pacificDay();
  const key = refused
    ? `classroom_size:${teacherId}:refused:${day}`
    : `classroom_size:${teacherId}:near:${day.slice(0, 7)}`;
  if (sizeAlertsFiled.has(key)) return;
  const filing = recordAlert(
    "classroom_size",
    refused
      ? "A teacher's classroom is too large to save. Their changes are being refused."
      : "A teacher's classroom is getting close to the most that can be saved.",
    { teacher_id: teacherId },
    key,
  ).then((filed) => {
    if (filed) sizeAlertsFiled.add(key);
  });
  // The classroom is already saved by now. A slow alert must not hold the reply
  // until the host gives up and the teacher is told the save failed.
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    filing,
    new Promise<void>((resolve) => { timer = setTimeout(resolve, SIZE_ALERT_WAIT_MS); }),
  ]);
  clearTimeout(timer);
}
