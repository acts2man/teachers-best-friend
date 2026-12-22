import type { Metadata } from "next";
import Link from "next/link";
import { PlanCards } from "@/components/marketing/plan-cards";
import { Questions } from "@/components/marketing/questions";

export const metadata: Metadata = {
  title: "Pricing — GradeLume",
  description: "Start free with 36 pages a month. Plans are measured in credits: one for each page you photograph or upload, and one for each new lesson plan.",
};

export const revalidate = 3600;

export default function PricingPage() {
  return (
    <>
      <section className="m-hero is-short">
        <div className="m-w">
          <h1>Start free. Pay when it’s part of your week.</h1>
          <p>Every plan includes standards alignment and reteaching lessons. What changes is how much you can scan and plan.</p>
        </div>
      </section>

      <section className="m-sec m-sage is-plans">
        <div className="m-w">
          <PlanCards detail />
          <p className="m-note">
            Running out mid-month? Add 100 credits for $5, or move up a plan. We’ll tell you before you hit the
            limit, not after.
          </p>
        </div>
      </section>

      <section className="m-sec">
        <div className="m-w m-split">
          <h2>One credit is one page.</h2>
          <div>
            <p className="m-lead">
              Pages are what cost us money, so pages are what we count: a student’s page, an answer key, a blank
              assignment, a roster.
            </p>
            <ul className="m-list">
              <li><b>A page is never charged twice</b>However many times we look at it. Grading work you’ve already scanned again is free.</li>
              <li><b>A new lesson plan is one credit</b>That covers the visual, hands-on and auditory versions. If a lesson doesn’t fully come back, you get the credit back.</li>
              <li><b>What a month looks like</b>A class of thirty with two assignments a week is about 240 pages.</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="m-sec m-sky">
        <div className="m-w m-split">
          <div>
            <h2>Buying for a school or district?</h2>
            <p className="m-lead">Site licensing comes with pooled credits and shared reteaching groups.</p>
          </div>
          <div className="m-acts is-end">
            <Link className="m-btn" href="/contact?topic=district">Talk to us</Link>
            <Link className="m-btn m-line" href="/for-districts">What districts ask us</Link>
          </div>
        </div>
      </section>

      <section className="m-sec">
        <div className="m-w m-ask">
          <h2>Questions about plans</h2>
          <Questions
            items={[
              ["Do I need a card to start?", "No. The free plan gives you 36 credits every month, which is enough for one class set."],
              ["What happens if I run out?", "We tell you before you reach the limit. You can add 100 credits for $5 or move up a plan."],
              ["Does grading something again use credits?", "No. Once a page has been scanned, grading it again is free."],
            ]}
          />
        </div>
      </section>
    </>
  );
}
