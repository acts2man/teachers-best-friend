import Image from "next/image";
import Link from "next/link";
import { DeletedNotice } from "@/components/marketing/deleted-notice";
import { DeskClose } from "@/components/marketing/desk-close";
import { LivingStack } from "@/components/marketing/living-stack";
import { OldLinks } from "@/components/marketing/old-links";
import { PlanCards } from "@/components/marketing/plan-cards";
import { TutorialVideo } from "@/components/marketing/tutorial-video";

export const revalidate = 3600;

export default function HomePage() {
  return (
    <>
      <OldLinks />
      <DeletedNotice />
      <LivingStack />

      <section className="m-sec m-sage">
        <div className="m-w">
          <div className="m-top">
            <h2>What GradeLume does for your week.</h2>
            <p>Who it’s for, how it works and what you get back, in about three and a half minutes.</p>
          </div>
          <TutorialVideo name="story" label="Video: what GradeLume is, who it’s for and how it works" />
        </div>
      </section>

      <section className="m-sec">
        <div className="m-w">
          <div className="m-top">
            <h2>These are the real screens.</h2>
            <p>One fourth-grade class, two tests, twenty-four made-up students. This is what you would be looking at.</p>
          </div>
          <div className="m-shots">
            <figure className="m-shot is-wide">
              <figcaption>
                <h3>The whole class in one picture</h3>
                <p>Every confirmed answer this school year, sorted by standard and by how hard the question was.</p>
              </figcaption>
              <Image src="/images/screens/grid.webp" width={1500} height={819} sizes="(max-width: 900px) 100vw, 780px"
                alt="The class grid. Operations and algebraic thinking is red at 50 percent and marked Reteach Recommended." />
            </figure>
            <figure className="m-shot is-tall">
              <figcaption>
                <h3>What’s behind the red</h3>
                <p>The weakest standard, and the most common errors on it.</p>
              </figcaption>
              <div className="m-crop">
                <Image src="/images/screens/panel.webp" width={768} height={1630} sizes="(max-width: 900px) 100vw, 380px"
                  alt="The panel for the red box, listing the weakest standards and the common errors" />
              </div>
            </figure>
          </div>
          <p className="m-more"><Link href="/for-teachers">See how a class set moves through it</Link></p>
        </div>
      </section>

      <section className="m-sec m-why">
        <div className="m-w">
          <h2>A score tells you half the class missed it. The papers tell you what to teach.</h2>
          <div className="m-vs">
            <div>
              <h3>What the score says</h3>
              <p className="m-big">12 of 24</p>
              <p>Question four went badly. Reteach the whole lesson, or guess.</p>
            </div>
            <div>
              <h3>What the papers say</h3>
              <ul className="m-same" aria-label="The same wrong answer, 182, on twelve papers">
                {Array.from({ length: 12 }, (_, i) => <li key={i} aria-hidden="true" style={{ backgroundPosition: `${(i % 6) * 20}% ${Math.floor(i / 6) * (100 / 3)}%` }} />)}
              </ul>
              <p>Twelve students got the same wrong answer. That’s one small group and one short lesson. The other twelve can move on.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="m-sec">
        <div className="m-w m-split">
          <div className="m-photo">
            <Image src="/images/scanning-worksheet.png" fill sizes="(max-width: 900px) 100vw, 560px"
              alt="A teacher photographing a worksheet on a classroom counter with a phone" />
          </div>
          <div>
            <h2>It does the first pass. You make the call.</h2>
            <ul className="m-list">
              <li><b>Your key is the standard</b>Grading starts after you confirm the answer key.</li>
              <li><b>Unclear answers wait for you</b>A faint or odd answer is set aside for you to read.</li>
              <li><b>Every score can change</b>Regrade one student or a whole group at any time.</li>
              <li><b>Math, reading and writing</b>Writing is scored trait by trait on your own rubric.</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="m-sec m-navy">
        <div className="m-w m-split">
          <div>
            <h2>For the person who has to say yes.</h2>
            <p className="m-lead">
              California’s student privacy law applies to us directly, whether or not your district has signed
              anything. Here is what that means in practice.
            </p>
            <Link className="m-btn m-white" href="/for-districts">What districts ask us</Link>
          </div>
          <dl className="m-facts">
            <div><dt>14 days</dt><dd>Then worksheet photos are deleted automatically.</dd></div>
            <div><dt>No lists</dt><dd>Grading never sends your class list to the AI. Initials or seat numbers work everywhere.</dd></div>
            <div><dt>No training</dt><dd>Student work is not used to train AI, by us or by our AI provider.</dd></div>
            <div><dt>No ads</dt><dd>None in the product, and student data is never sold.</dd></div>
          </dl>
        </div>
      </section>

      <section className="m-sec m-sage">
        <div className="m-w">
          <h2>Start with one class set. It’s free.</h2>
          <PlanCards />
          <p className="m-note">
            One credit is one page you photograph or upload, or one new lesson plan. Grading the same page again is free.{" "}
            <Link href="/pricing">Compare plans and see what counts as a credit</Link>
          </p>
        </div>
      </section>

      <DeskClose />
    </>
  );
}
