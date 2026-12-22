import type { Metadata } from "next";
import { requireCodeHolder } from "@/lib/admin-gate";
import { TwoStep } from "@/components/admin/two-step";

export const metadata: Metadata = {
  title: "Sign-in code — GradeLume",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/**
 * Where an administrator turns on the second sign-in step, and enters the code
 * when it is asked for. Outside /admin on purpose: the admin pages send people
 * here, so this one cannot ask for the code itself. It reads nothing but the
 * administrator's own sign-in.
 */
export default async function TwoStepPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const admin = await requireCodeHolder();
  const { next } = await searchParams;
  return <TwoStep state={admin.secondStep} next={next === "/regression" ? next : "/admin"} />;
}
