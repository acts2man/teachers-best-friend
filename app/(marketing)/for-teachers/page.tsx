import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { DeskClose } from "@/components/marketing/desk-close";
import { Questions } from "@/components/marketing/questions";
import { TutorialVideo } from "@/components/marketing/tutorial-video";

/* One step video, with the words beside it. They sit between the page's other sections, never in a block. */
function Step({ name, title, children, flipped, tone }: { name: string; title: string; children: React.ReactNode; flipped?: boolean; tone?: string }) {
  return (
    <section className={tone ? "m-sec " + tone : "m-sec"}>
      <div className={flipped ? "m-w m-split is-video is-flipped" : "m-w m-split is-video"}>
        <div>
          <h2>{title}</h2>
          <p className="m-lead">{children}</p>
        </div>
        <TutorialVideo name={name} label={"Video: " + title} />
      </div>
    </section>
  );
}

export const metadata: Metadata = {
  title: "For teachers — GradeLume",
  description:
    "Photograph a class set, check it against your own answer key, see which students gave the same answer, and get a lesson for the standard they missed.",
};

export default function ForTeachersPage() {
  return (
    <>
      <section className="m-hero">
        <div className="m-w m-hero-in">
          <div>
            <h1>Your evening back, and a better Monday.</h1>
            <p>
              You already know how to teach the lesson. The hours go into finding out who needs which one.
              This is how GradeLume finds out, step by step, with you deciding at each one.
            </p>
            <div className="m-acts">
              <Link className="m-btn m-lime" href="/signup">Grade a class set free</Link>
              <Link className="m-btn m-ghost" href="/pricing">See pricing</Link>
            </div>
          </div>
          <div className="m-photo">
            <Image src="/images/teacher-overwhelmed.png" fill priority sizes="(max-width: 900px) 100vw, 560px"
              alt="A teacher at a desk after school, working through a tall stack of student papers" />
          </div>
        </div>
      </section>

      <Step name="classes" title="Set up your classes." tone="m-sage">
        One class for each period or group. Bring in your list, or type it, and every class keeps its own results.
      </Step>

      <section className="m-sec">
        <div className="m-w">
          <h2>From stack to lesson</h2>
          <ol className="m-steps">
            <li>
              <h3>Photograph</h3>
              <p>Hold your phone over each page, or upload a PDF. Handwriting is fine, and you can scan a whole stack at once.</p>
            </li>
            <li>
              <h3>Align</h3>
              <p>For built-in California grades, each question is matched to the state’s official list. You confirm or change every match.</p>
            </li>
            <li>
              <h3>Score</h3>
              <p>Answers are read and checked against your key. You see every result and can change any of them.</p>
            </li>
            <li>
              <h3>Reteach</h3>
              <p>You see who needs what, and get a lesson for the standard they missed.</p>
            </li>
          </ol>
        </div>
      </section>

      <Step name="assessment" title="Start from your own test." flipped tone="m-why">
        Choose what you’re teaching, then upload or photograph the test you already wrote. Each question is matched to a standard for you to check.
      </Step>

      <section className="m-sec" id="coverage">
        <div className="m-w m-split">
          <div>
            <h2>Standards we cover today</h2>
            <p className="m-lead">We’d rather tell you exactly what’s built in than imply everything is.</p>
          </div>
          <div>
            <table className="m-table">
              <thead><tr><th>Standards</th><th>Where they come from</th></tr></thead>
              <tbody>
                <tr><td>California Grade 4, math and English language arts</td><td>Verified, official CDE wording</td></tr>
                <tr><td>California, other grades from Kindergarten to Grade 8</td><td>Built in, from the official CDE documents</td></tr>
                <tr><td>Other states, and California high school</td><td>Looked up by AI when you ask. Check each code</td></tr>
              </tbody>
            </table>
            <p className="m-note">
              When a set was looked up by AI, the app says so on the Standards page, so you know to check it
              against your state’s document. Teaching a grade we don’t cover yet?{" "}
              <Link href="/contact">Tell us</Link> and it moves up the list.
            </p>
          </div>
        </div>
      </section>

      <Step name="answer-key" title="Your key decides what’s right.">
        Upload your key, photograph it or type it. Grading starts only after you confirm it.
      </Step>

      <section className="m-sec m-why">
        <div className="m-w m-split">
          <div>
            <h2>Writing, scored with your rubric.</h2>
            <p className="m-lead">
              Add a writing assignment and your rubric. GradeLume suggests a score for each trait, and you change
              any you disagree with.
            </p>
          </div>
          <div className="m-photo">
            <Image src="/images/one-on-one.png" fill sizes="(max-width: 900px) 100vw, 560px"
              alt="A teacher sitting beside a student and going over their work" />
          </div>
        </div>
      </section>

      <Step name="student-work" title="Scan the whole stack." flipped>
        Photograph each page with your phone. Pages are matched to students by name, and matching answers are grouped so you decide once.
      </Step>

      <section className="m-sec m-sage">
        <div className="m-w m-split is-screen">
          <div>
            <h2>Grade the answer, not the paper.</h2>
            <p className="m-lead">
              Students who gave the same answer sit together, however they wrote it. Twelve wrote 182, so you
              decide once for all twelve.
            </p>
            <ul className="m-list">
              <li><b>Partial credit is yours</b>Give the group full, some or no points, and change it later.</li>
              <li><b>Name the mistake</b>A wrong answer usually comes with a suggested error type. You confirm it or change it.</li>
              <li><b>Take anyone out of the group</b>Grade one student on their own whenever the work shows more than the answer does.</li>
            </ul>
          </div>
          <div className="m-frame">
            <Image src="/images/screens/q4.webp" width={1300} height={1420} sizes="(max-width: 900px) 100vw, 620px"
              alt="Question 4, with twelve students grouped under the answer 182, the correct answer, 106, and an error type: Setup/Method Error" />
          </div>
        </div>
      </section>

      <Step name="whole-class" title="See the whole class." tone="m-why">
        Every confirmed answer in one picture: who needs help, on which standard, and who is ready for more.
      </Step>

      <section className="m-sec">
        <div className="m-w m-split is-screen is-flipped">
          <div>
            <h2>A lesson you’d be willing to teach.</h2>
            <p className="m-lead">
              Objective, timed phases, practice and an exit ticket, on the standard that needs it. Every line
              can be edited.
            </p>
            <ul className="m-list">
              <li><b>Three ways in</b>Visual, hands-on and auditory versions of the same lesson.</li>
              <li><b>The right group</b>Group students by how they did on the test, and start the lesson with them already picked.</li>
              <li><b>Not only for the red</b>Students who are ready for more get their own next step.</li>
            </ul>
          </div>
          <div className="m-frame">
            <Image src="/images/screens/lesson.webp" width={1200} height={1631} sizes="(max-width: 900px) 100vw, 620px"
              alt="A lesson on multi-step word problems, with visual, hands-on and auditory approaches" />
          </div>
        </div>
      </section>

      <Step name="reteach" title="Teach it on Monday." flipped tone="m-sage">
        Turn a gap into a lesson with practice and an exit ticket, then record how it went.
      </Step>

      <section className="m-sec m-sage">
        <div className="m-w m-ask">
          <h2>Questions teachers ask</h2>
          <Questions
            items={[
              ["How well does it read handwriting?", "Well enough to be useful, not well enough to trust blindly. Faint pencil, crossed-out work and answers in the margins cause misreads. That’s why you can see and change every score. Think of it as a very fast first pass, with you doing the judgment calls."],
              ["Do I have to enter my students’ names?", "No. You need some way to tell students apart, such as initials, a number or a nickname. A real name is never required, and we’d gently suggest not using one."],
              ["What happens to the photos?", "They’re processed, the results are saved, and the photo is deleted automatically 14 days after you upload it. You can also delete anything yourself at any time."],
              ["What if the standard it picks is wrong?", "Change it. The app suggests one and you confirm it. Your correction is what gets recorded."],
              ["Can it grade essays or open-ended work?", "Yes, with your rubric. Add a writing assignment and the app suggests a score for each rubric trait. You can change any of them."],
              ["My district hasn’t approved this. Can I still use it?", "Check your district’s policy on classroom tools first, because we can’t know it for you. Our privacy commitments apply either way, and we’re glad to talk to your district directly if it helps."],
            ]}
          />
        </div>
      </section>

      <DeskClose />
    </>
  );
}
