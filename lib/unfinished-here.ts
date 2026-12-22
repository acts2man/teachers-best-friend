import { countStoredShots } from "@/lib/scan-store";

/** A scan draft older than this is no longer offered back, so it holds nobody.
 * Same figure as DRAFT_LIFETIME in components/teacher-class-scan.tsx. */
const DRAFT_LIFETIME = 7 * 24 * 60 * 60 * 1000;

type Store = Pick<Storage, "length" | "key" | "getItem">;

/**
 * Does this browser hold scan work at this address that would be left behind by
 * moving to another domain? Three places keep it: the draft of the piles
 * (localStorage `tbf.scan-draft.*`), the names of pages that failed to upload
 * (sessionStorage `tbf.scan-lost.*`), and camera photos not yet uploaded
 * (IndexedDB, lib/scan-store.ts).
 *
 * Anything it cannot read counts as unfinished: staying on the old address
 * costs nothing, and leaving a class set behind does.
 */
export async function hasUnfinishedScanHere(
  from: { local: () => Store; session: () => Store; shots: () => Promise<number | null> } = {
    local: () => localStorage,
    session: () => sessionStorage,
    shots: countStoredShots,
  },
  now = Date.now(),
): Promise<boolean> {
  try {
    const session = from.session();
    for (let i = 0; i < session.length; i++) if (session.key(i)?.startsWith("tbf.scan-lost.")) return true;
    const local = from.local();
    for (let i = 0; i < local.length; i++) {
      const key = local.key(i);
      if (key?.startsWith("tbf.scan-draft.") && !draftExpired(local.getItem(key), now)) return true;
    }
    return (await from.shots()) !== 0;
  } catch {
    return true;
  }
}

function draftExpired(raw: string | null, now: number): boolean {
  try {
    const savedAt = JSON.parse(raw ?? "null")?.savedAt;
    return typeof savedAt === "number" && now - savedAt > DRAFT_LIFETIME;
  } catch {
    return false;
  }
}
