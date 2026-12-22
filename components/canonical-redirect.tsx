"use client";

import { useEffect } from "react";
import { canonicalRedirectTarget, movedAddressTarget } from "@/lib/canonical-host";
import { hasUnfinishedScanHere } from "@/lib/unfinished-here";

/**
 * On load, if the page is being served from a non-canonical host in
 * production, send the person to the same path on the real site.
 *
 * This is the half that rescues a bookmark. The server guard (proxy.ts) makes a
 * stale permalink's API and auth routes inert; this moves the human off it so
 * they land on the real site, signed-in state intact, and can re-save the
 * bookmark. It runs only when the shared rule (canonicalRedirectTarget →
 * hostGuardEnforced) says production and the host is wrong; on the canonical
 * host, on deploy previews, branch deploys and localhost it does nothing.
 *
 * The site's own old netlify.app address still works, so a page opened there
 * moves to the new domain only when this browser holds no unfinished scan: that
 * work is kept per address and would be left behind.
 *
 * Renders nothing. Mounted once at the root so it covers every page.
 */
export function CanonicalRedirect() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const target = canonicalRedirectTarget(window.location);
    if (target) {
      window.location.replace(target);
      return;
    }
    if (!movedAddressTarget(window.location)) return;
    let live = true;
    void hasUnfinishedScanHere().then((unfinished) => {
      // Read again: the person may have moved to another page meanwhile.
      const moved = movedAddressTarget(window.location);
      if (live && !unfinished && moved) window.location.replace(moved);
    });
    return () => {
      live = false;
    };
  }, []);
  return null;
}
