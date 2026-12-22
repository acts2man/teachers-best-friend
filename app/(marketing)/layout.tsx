import type { Metadata } from "next";
import Link from "next/link";
import { Figtree, Newsreader } from "next/font/google";
import { SiteHeader } from "@/components/marketing/site-header";
import "../tbf-tokens.css";
import "./marketing.css";
import { BrandLogo } from "@/components/brand-logo";

const newsreader = Newsreader({ subsets: ["latin"], axes: ["opsz"], variable: "--font-newsreader", display: "swap" });
const figtree = Figtree({ subsets: ["latin"], variable: "--font-figtree", display: "swap" });

export const metadata: Metadata = {
  title: "GradeLume — The stack goes in. Monday’s lesson comes out.",
  description:
    "Photograph student work, get it aligned to California standards, and get reteaching material for the standards students missed. No student names required. Nothing used to train AI.",
};

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`tbf mk ${newsreader.variable} ${figtree.variable}`}>
      <a className="m-skip" href="#content">Skip to the page</a>
      <SiteHeader />

      <main id="content">{children}</main>

      <footer className="m-footer">
        <div className="m-w m-foot">
          <div>
            <Link href="/" className="m-plate" aria-label="GradeLume — home">
              <BrandLogo />
            </Link>
            <p>Built by two teachers who were tired of Sunday nights.</p>
          </div>
          <div>
            <h2>Product</h2>
            <Link href="/">Home</Link>
            <Link href="/for-teachers">For teachers</Link>
            <Link href="/pricing">Pricing</Link>
            <Link href="/for-teachers#coverage">Standards coverage</Link>
            <Link href="/login">Sign in</Link>
            <Link href="/login?next=/admin">Admin sign in</Link>
          </div>
          <div>
            <h2>Schools and privacy</h2>
            <Link href="/for-districts">For districts</Link>
            <Link href="/legal/student-data-privacy">Student data privacy</Link>
            <Link href="/legal/how-we-use-ai">How we use AI</Link>
            <Link href="/legal/dpa">District agreement</Link>
          </div>
          <div>
            <h2>Company</h2>
            <Link href="/contact">Contact us</Link>
            <Link href="/legal/privacy">Privacy policy</Link>
            <Link href="/legal/terms">Terms of service</Link>
          </div>
        </div>
        <div className="m-w m-foot-end">
          <span>© {new Date().getFullYear()} GradeLume. All rights reserved.</span>
          <span>SOPIPA-compliant. No advertising. Never trained on student work.</span>
        </div>
      </footer>
    </div>
  );
}
