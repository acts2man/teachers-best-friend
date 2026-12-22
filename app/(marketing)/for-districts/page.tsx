import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Questions } from "@/components/marketing/questions";
import { TutorialVideo } from "@/components/marketing/tutorial-video";

export const metadata: Metadata = {
  title: "For districts — GradeLume",
  description:
    "Turn the tests your teachers already give into standards evidence, small groups and ready-to-teach lessons. No student accounts or devices, worksheet photos deleted after 14 days, and agreements your district can sign.",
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
        <div className="m-w m-hero-in">
          <div>
            <h1>Help every teacher know what to teach next.</h1>
            <p>
              Your students already show what they know, on paper, every week. GradeLume helps teachers turn
              that work into standards evidence, small groups and lessons, while it can still change the unit.
            </p>
            <div className="m-acts">
              <Link className="m-btn m-white" href="/contact?topic=district">Talk to us about your district</Link>
              <a className="m-btn m-ghost" href="#privacy">See how we protect student data</a>
            </div>
          </div>
          <div className="m-photo">
            <Image src="/images/district-team.webp" fill priority sizes="(max-width: 900px) 100vw, 620px"
              alt="Three teachers around a library table, going over printed pages together" />
          </div>
        </div>
      </section>

      <section className="m-sec m-why">
        <div className="m-w m-stat">
          <p className="m-stat-n">84%</p>
          <div>
            <h2>of teachers say the workday isn’t long enough for the work.</h2>
            <p className="m-lead">
              Grading, planning, paperwork and email spill past it. GradeLume takes the first pass at the
              grading and drafts the reteach lesson, so more of a teacher’s time can go to students.
            </p>
            <p className="m-note">
              U.S. public K–12 teachers.{" "}
              <a href="https://www.pewresearch.org/social-trends/2024/04/04/how-teachers-manage-their-workload/">Pew Research Center, 2024</a>
            </p>
          </div>
        </div>
      </section>

      <section className="m-sec">
        <div className="m-w">
          <h2>Useful at every level of a district.</h2>
          <div className="m-three is-under">
            <div>
              <h3>In the classroom</h3>
              <p>
                Teachers photograph a class set and check it against their own answer key. They see who needs
                what, and start from a drafted lesson instead of a blank page.
              </p>
            </div>
            <div>
              <h3>In the school</h3>
              <p>
                Grade-level teams can bring the same kind of evidence to the table: results by standard, common
                errors, and reports a teacher can print or export.
              </p>
            </div>
            <div>
              <h3>At the district office</h3>
              <p>
                Nothing new to schedule, and no devices to hand out. It works with the paper tests and the
                curriculum your schools already use, under an agreement you can sign.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="m-sec m-sage">
        <div className="m-w m-split is-screen">
          <div>
            <h2>One language for “how are they doing?”</h2>
            <p className="m-lead">
              Confirmed answers are filed by standard and by how much thinking the question asked for, so
              two teachers can compare notes and mean the same thing.
            </p>
            <ul className="m-list">
              <li><b>California’s own wording</b>Kindergarten to Grade 8, math and English language arts, built in from the official state documents.</li>
              <li><b>Your scale</b>Percentages, or standards-based 0 to 4 scores.</li>
              <li><b>Your standards too</b>Teachers can add district standards beside the state’s.</li>
            </ul>
          </div>
          <figure>
            <div className="m-card">
              <Image src="/images/screens/grid.webp" width={1500} height={819} sizes="(max-width: 900px) 100vw, 800px"
                alt="A class grid by standard and depth of knowledge. Operations and algebraic thinking is at 50 percent and marked Reteach Recommended." />
            </div>
            <figcaption className="m-cap">The screens on this page are real. The students in them are made up.</figcaption>
          </figure>
        </div>
      </section>

      <section className="m-sec">
        <div className="m-w m-split is-screen is-flipped">
          <div>
            <h2>Check the test before students take it.</h2>
            <p className="m-lead">
              A low score sometimes says more about the test than the class. Teachers can see which standards
              their own test covers, and how deep the questions go.
            </p>
            <ul className="m-list">
              <li><b>Coverage</b>Which of the intended standards are missing, thin or well covered.</li>
              <li><b>Rigor</b>This sample has eight questions and none above skill level. That’s worth knowing on Monday, not in May.</li>
              <li><b>A way to fix it</b>When a question is weakly matched, the app suggests how to strengthen it.</li>
            </ul>
          </div>
          <div className="m-pair">
            <div className="m-card">
              <Image src="/images/screens/coverage.webp" width={1300} height={920} sizes="(max-width: 900px) 100vw, 560px"
                alt="A test’s standards report. Three standards are covered. Place value and comparison is limited, with one question." />
            </div>
            <div className="m-card">
              <Image src="/images/screens/demand.webp" width={900} height={1033} sizes="(max-width: 900px) 100vw, 330px"
                alt="Cognitive demand for the same test: two recall questions, six skill and concept questions, none that ask for strategic or extended thinking" />
            </div>
          </div>
        </div>
      </section>

      <section className="m-sec m-why">
        <div className="m-w m-split is-screen">
          <div>
            <h2>Make intervention time count.</h2>
            <p className="m-lead">
              Small-group time works best when the right students are in the group. GradeLume suggests groups
              from what students got wrong, then drafts a lesson for that skill.
            </p>
            <ul className="m-list">
              <li><b>Groups by need</b>Students who share a gap on the same standard are listed together.</li>
              <li><b>A lesson for the gap</b>Objective, timed phases, practice and an exit ticket. The teacher can edit all of it.</li>
              <li><b>Then check again</b>The teacher records the exit ticket, and it joins each student’s results for the next round of groups.</li>
            </ul>
          </div>
          <div className="m-over">
            <div className="m-photo">
              <Image src="/images/district-small-group.webp" fill sizes="(max-width: 900px) 100vw, 760px"
                alt="A teacher working with four students at a small table while others write at their desks" />
            </div>
            <div className="m-card">
              <Image src="/images/screens/group.webp" width={900} height={996} sizes="(max-width: 900px) 70vw, 340px"
                alt="A suggested small group for multi-digit multiplication: five made-up students, 48 percent group average, and a button to plan the lesson" />
            </div>
          </div>
        </div>
      </section>

      <section className="m-sec">
        <div className="m-w m-split is-screen is-flipped">
          <div>
            <h2>Walk into the meeting with evidence.</h2>
            <p className="m-lead">
              A teacher can print a student’s report for a family conference, a team meeting or an IEP team to
              use as one input among many.
            </p>
            <ul className="m-list">
              <li><b>One student only</b>The app puts no classmate’s name or score on the page. A class average appears only where at least five other students answered.</li>
              <li><b>Progress by standard</b>Dated results for each standard the teacher chooses to include.</li>
              <li><b>Take it with you</b>Print it, save it as a PDF, or export class results as a spreadsheet.</li>
            </ul>
          </div>
          <div className="m-card">
            <Image src="/images/screens/report.webp" width={1400} height={1299} sizes="(max-width: 900px) 100vw, 760px"
              alt="A printed progress report for a made-up fourth grader, with results by standard and depth of knowledge beside the class average" />
          </div>
        </div>
      </section>

      {/* The district film goes here when it is made: public/tutorials/districts.mp4, .vtt and -poster.jpg. */}
      <section className="m-sec m-navy">
        <div className="m-w m-split is-video">
          <div>
            <h2>See what a teacher sees.</h2>
            <p className="m-lead">
              One class, after its tests are graded: who needs help, on which standard, and who is ready for more.
            </p>
          </div>
          <TutorialVideo name="whole-class" label="Video: see the whole class" />
        </div>
      </section>

      <section className="m-sec m-sage">
        <div className="m-w">
          <h2>Start small, and judge it on your own evidence.</h2>
          <p className="m-lead">You don’t have to decide for the whole district. Here is a first step we’d suggest.</p>
          <ol className="m-steps">
            <li><h3>Sign first</h3><p>Your privacy officer reviews the agreement before any student work goes in.</p></li>
            <li><h3>Pick one team</h3><p>One grade level or one department, with teachers who want to try it.</p></li>
            <li><h3>Teach one unit</h3><p>They use it on the tests they were going to give anyway.</p></li>
            <li><h3>Ask them</h3><p>Did it save time? How often did they change a score? Did it change what they taught?</p></li>
          </ol>
        </div>
      </section>

      <section className="m-sec" id="privacy">
        <div className="m-w">
          <h2>Student privacy, in plain words.</h2>
          <p className="m-lead">
            If a teacher in your district has already signed up, every commitment in this section already applies
            to your students’ data. If you need it in writing, send us your agreement or ask for ours.
          </p>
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
              ["Do students need accounts or devices?", "No. Students work on paper, as they do now. Only the teacher signs in."],
              ["Can administrators see every classroom’s results?", "Not today. School and district administrators can’t open a teacher’s classes, and there is no district dashboard. Teachers choose what to print or export and bring to a meeting."],
              ["Does it replace our benchmark tests or curriculum?", "No. It works with the tests and rubrics your teachers already use, and helps them act on the results sooner."],
              ["What if a school isn’t in California?", "The app can look up another state’s standards with AI when a teacher asks. It says so on the screen, so the teacher knows to check each code against the state’s document."],
              ["Which company provides the AI?", "OpenAI, through its business API. Our student data privacy page lists what it receives and how long it keeps it."],
              ["Can the AI see a student’s name?", "It can, if the name is written on the page that was photographed, or if a teacher imports a roster from a photo or PDF. Grading never sends a class list or a name as text. Teachers who want to avoid it can have students write initials or a seat number."],
              ["Who has the final say on a score?", "The teacher. The first pass is a suggestion. The teacher confirms the answer key, and can change any standard or score."],
              ["Can we have our data deleted?", "Yes. Any school can direct us to delete student data, and a contract isn’t needed for that."],
            ]}
          />
        </div>
      </section>

      <section className="m-desk is-navy">
        <div className="m-desk-words">
          <h2>Bring us your hardest question.</h2>
          <Link className="m-btn m-white" href="/contact?topic=district">Talk to us about your district</Link>
          <p>Tell us your district, roughly how many teachers, and which agreements your privacy officer needs to see.</p>
        </div>
        <div className="m-desk-photo">
          <Image src="/images/district-hallway.webp" fill sizes="(max-width: 900px) 100vw, 50vw"
            alt="A principal and a teacher in a school hallway, reading a page together" />
        </div>
      </section>
    </>
  );
}
