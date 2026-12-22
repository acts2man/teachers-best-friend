"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/* Until 22 Dec 2026 the site was one long page, and links to its sections were
   shared. A part after # never reaches the server, so it is sent on from here. */
const MOVED: Record<string, string> = {
  "#how": "/for-teachers",
  "#coverage": "/for-teachers#coverage",
  "#privacy": "/for-districts",
  "#districts": "/for-districts",
  "#pricing": "/pricing",
};

export function OldLinks() {
  const router = useRouter();
  useEffect(() => {
    const to = MOVED[window.location.hash];
    if (to) router.replace(to);
  }, [router]);
  return null;
}
