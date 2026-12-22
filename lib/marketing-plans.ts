/* Pricing is read from the same table the app meters against, so the public
   pages can never drift from what the database enforces. Falls back to the
   seeded values if the query fails at build time. */
export type ListedPlan = { id: string; name: string; price_cents: number; scan_quota: number; seat_based: boolean; sort_order: number };

export async function getPlans(): Promise<ListedPlan[]> {
  try {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
    const { data } = await sb.from("plans").select("id,name,price_cents,scan_quota,seat_based,sort_order").eq("active", true).eq("listed", true).order("sort_order");
    if (data?.length) return data;
  } catch {}
  // Last-resort fallback only. Until the plans_read policy was opened to anon
  // this query returned nothing on every build, so the site quietly served
  // this list instead -- and it had drifted: it advertised "Pro $19.00" while
  // the table metered "Tier 1" at $19.99, and omitted Tier 3 entirely. Keep it
  // in step with public.plans whenever prices change.
  return [
    { id: "free", name: "Free", price_cents: 0, scan_quota: 36, seat_based: false, sort_order: 1 },
    { id: "tier1", name: "Tier 1", price_cents: 1999, scan_quota: 500, seat_based: false, sort_order: 3 },
    { id: "tier2", name: "Tier 2", price_cents: 2999, scan_quota: 1000, seat_based: false, sort_order: 5 },
    { id: "tier3", name: "Tier 3", price_cents: 3999, scan_quota: 1500, seat_based: false, sort_order: 6 },
  ];
}

/* $0 and whole-dollar plans read cleanly; a plan with cents keeps them instead
   of rounding up. */
export function priceLabel(cents: number) {
  if (cents === 0) return "$0";
  return `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
}
