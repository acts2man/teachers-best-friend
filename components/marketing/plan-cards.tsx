import Link from "next/link";
import { getPlans, priceLabel } from "@/lib/marketing-plans";

const GOOD_FOR: Record<string, string> = {
  free: "Trying it on one class set",
  tier1: "Multiple periods, or checking every assignment",
  tier2: "Every assignment, every class, all year",
  tier3: "A whole department, or a heavy secondary load",
};

/** The plans on sale, from the database. `detail` adds what each one includes. */
export async function PlanCards({ detail = false }: { detail?: boolean }) {
  const plans = await getPlans();
  return (
    <ul className="m-plans">
      {plans.map((p) => {
        const best = p.id === "tier1";
        const team = p.id === "team";
        const free = p.id === "free";
        return (
          <li key={p.id} className={best ? "is-best" : undefined}>
            <h3>{p.name}{best && <span className="m-tag">Recommended</span>}</h3>
            <p className="m-price">
              <b>{priceLabel(p.price_cents)}</b>
              {free ? "" : p.seat_based ? " per seat, a month" : " a month"}
            </p>
            <p className="m-quota"><b>{p.scan_quota.toLocaleString("en-US")}</b> credits a month{p.seat_based ? " per seat" : ""}</p>
            <p className="m-for">{GOOD_FOR[p.id] ?? ""}</p>
            {detail && (
              <dl>
                <div><dt>Standards alignment</dt><dd>Included</dd></div>
                <div><dt>Reteaching lessons</dt><dd>Included</dd></div>
                <div><dt>Progress over time</dt><dd>{free ? "30 days" : "Included"}</dd></div>
                <div><dt>Shared reteaching groups</dt><dd>{team ? "Across the team" : free ? "Not included" : "Your classes"}</dd></div>
              </dl>
            )}
            <Link href={team ? "/contact" : `/signup?plan=${p.id}`} className={best ? "m-btn m-lime" : "m-btn"}>
              {free ? "Start free" : team ? "Talk to us" : "Choose " + p.name}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
