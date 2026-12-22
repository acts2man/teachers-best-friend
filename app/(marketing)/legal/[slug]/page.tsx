import { notFound } from "next/navigation";
import { readFile } from "node:fs/promises";
import path from "node:path";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const DOCS: Record<string, { file: string; title: string; audience: string }> = {
  "terms":                { file: "terms.md",                title: "Terms of Service",                audience: "Teachers" },
  "privacy":              { file: "privacy.md",              title: "Privacy Policy",                  audience: "Everyone" },
  "student-data-privacy": { file: "student-data-privacy.md", title: "Student Data Privacy Commitments", audience: "Schools and districts" },
  "how-we-use-ai":        { file: "how-we-use-ai.md",        title: "How We Use AI",                   audience: "Teachers" },
  "dpa":                  { file: "dpa.md",                  title: "Data Processing Addendum",        audience: "Schools and districts" },
};

export function generateStaticParams() {
  return Object.keys(DOCS).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const doc = DOCS[slug];
  return doc ? { title: `${doc.title} — GradeLume` } : {};
}

export default async function LegalPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const doc = DOCS[slug];
  if (!doc) notFound();

  const raw = await readFile(path.join(process.cwd(), "content", "legal", doc.file), "utf8");
  // Strip the top-level H1 (the page sets its own) and the draft warning blockquote.
  const body = raw.replace(/^# .*\n/, "").replace(/^> \*\*DRAFT[\s\S]*?\n\n/m, "");

  return (
    <article>
      <header className="m-hero is-short">
        <div className="m-w">
          <h1>{doc.title}</h1>
          <p>Written for: {doc.audience}</p>
        </div>
      </header>
      <div className="m-w m-legal">
        <nav aria-label="Policies">
          {Object.entries(DOCS).map(([s, d]) => (
            <Link key={s} href={`/legal/${s}`} aria-current={s === slug ? "page" : undefined}>{d.title}</Link>
          ))}
        </nav>
        <div className="m-legal-body">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{body}</ReactMarkdown>
        </div>
      </div>
    </article>
  );
}
