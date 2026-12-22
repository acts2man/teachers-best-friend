import type { Metadata } from "next";
import Link from "next/link";
import { Questions } from "@/components/marketing/questions";

export const metadata: Metadata = {
  title: "For districts — GradeLume",
  description:
    "How GradeLume handles student data: photos deleted after 14 days, no class list sent when work is graded, no training on student work, no advertising, and agreements your district can sign.",
};

const DOCS: [string, string, string][] = [
  ["/legal/student-data-privacy", "Student data privacy commitments", "What we collect, where it goes, how long it stays, and who can direct us to delete it."],
  ["/legal/how-we-use-ai", "How we use AI", "What is sent to the AI provider, what is not, and what a teacher decides."],
  ["/legal/dpa", "District agreement", "A draft of our data processing addendum. Ask us for the current copy."],
  ["/legal/privacy", "Privacy policy", "The full policy that applies to everyone who uses GradeLume."],
];

export default function ForDistrictsPage() {
  return (
    <>
      <section className="m-hero m-navy">
        <div className="m-w">
          <h1>Student privacy, in plain words.</h1>
          <p>
            If a teacher in your district has already signed up, every commitment on this page already applies
            to your students’ data. If you need it in writing, send us your agreement or ask for ours.
          </p>
          <div className="m-acts">
            <Link className="m-btn m-white" href="/contact?topic=district">Talk to us about your district</Link>
            <Link className="m-btn m-ghost" href="/legal/student-data-privacy">Read our commitments</Link>
          </div>
        </div>
      </section>

      <section className="m-sec">
        <div className="m-w">
          <h2>What happens to student work</h2>
          <dl className="m-facts is-grid">
            <div><dt>14 days</dt><dd>Worksheet photos are deleted automatically 14 days after upload. The scores stay. The photograph doesn’t.</dd></div>
            <div><dt>Names optional</dt><dd>Every feature works with initials or a seat number. A real name is never required.</dd></div>
            <div><dt>No lists</dt><dd>Grading never sends a class list to the AI provider, or a name as text. A photo can show a name if one is written on the page. If a teacher imports a roster from a photo or PDF, the AI reads that file.</dd></div>
            <div><dt>No training</dt><dd>Student work is never used to train AI, by us or by our AI provider. It’s in the contract.</dd></div>
            <div><dt>No ads</dt><dd>None, anywhere in the product. Student data is never sold.</dd></div>
            <div><dt>Teachers decide</dt><dd>AI suggests. The teacher reviews the scores and standards, and can change any of them.</dd></div>
          </dl>
        </div>
      </section>

      <section className="m-sec m-sky">
        <div className="m-w m-split">
          <div>
            <h2>What you can ask for in writing</h2>
            <p className="m-lead">
              California’s student privacy law applies to us directly, whether or not your district has signed
              anything with us.
            </p>
          </div>
          <ul className="m-list">
            <li><b>SOPIPA compliance statement</b>Written for a privacy officer.</li>
            <li><b>California Student Data Privacy Agreement</b>Send us your district’s copy to review.</li>
            <li><b>AB 1584 provisions</b>On request, including your ownership of student records.</li>
            <li><b>Deletion on your direction</b>Any school can direct us to delete student data, with or without a contract.</li>
            <li><b>Site licensing</b>Arranged with you directly.</li>
          </ul>
        </div>
      </section>

      <section className="m-sec">
        <div className="m-w">
          <h2>Read it before you call us</h2>
          <ul className="m-docs">
            {DOCS.map(([href, name, what]) => (
              <li key={href}><Link href={href}><b>{name}</b><span>{what}</span></Link></li>
            ))}
          </ul>
        </div>
      </section>

      <section className="m-sec m-sage">
        <div className="m-w m-ask">
          <h2>Questions districts ask</h2>
          <Questions
            items={[
              ["Which company provides the AI?", "OpenAI, through its business API. Our student data privacy page lists what it receives and how long it keeps it."],
              ["Can the AI see a student’s name?", "It can, if the name is written on the page that was photographed, or if a teacher imports a roster from a photo or PDF. Grading never sends a class list or a name as text. Teachers who want to avoid it can have students write initials or a seat number."],
              ["Who has the final say on a score?", "The teacher. The first pass is a suggestion. The teacher confirms the answer key, and can change any standard or score."],
              ["Can we have our data deleted?", "Yes. Any school can direct us to delete student data, and a contract isn’t needed for that."],
            ]}
          />
        </div>
      </section>

      <section className="m-sec m-navy m-end">
        <div className="m-w">
          <h2>Bring us your hardest question.</h2>
          <p className="m-lead">Tell us your district, roughly how many teachers, and which agreements your privacy officer needs to see.</p>
          <Link className="m-btn m-white" href="/contact?topic=district">Talk to us about your district</Link>
        </div>
      </section>
    </>
  );
}
