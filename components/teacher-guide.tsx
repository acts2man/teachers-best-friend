"use client";
import {
  ArrowRight,
  BookOpen,
  Camera,
  ClipboardCheck,
  Files,
  House,
  Library,
  Lightbulb,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useTeacher } from "./teacher-context";
import { Action, PageTitle, Pill } from "./teacher-shared";
import { WalkthroughReplay } from "./onboarding/onboarding";

const steps = [
  {
    title: "Set up your classes",
    video: "classes",
    where: "Classes · the classroom switcher at the top",
    lead: "One class per period or group. Every class keeps its own roster, assessments, evidence, and lesson plans, so the record builds from one assessment to the next.",
    points: [
      "Open Classes and press Add class. Name it the way you think about it, such as Period 3 · Math 7, and choose your state’s standards.",
      "Open the class and press Add students. Photograph a printed roster or upload a PDF and the names fill in for your review, or type them one per line.",
      "Spelled a name wrong? Open the student and press Rename. Their grades, scanned pages, and evidence stay with them.",
      "Switch between classes anytime with the classroom switcher in the top bar.",
    ],
    tip: "The Explorers sample class is fictional. Use it to explore, then add your own classes when you’re ready.",
    actions: [
      { label: "Open classes", href: "/classes" },
    ],
  },
  {
    title: "Create an assessment",
    video: "assessment",
    where: "Assessments → New assessment",
    lead: "Start with what you intend to measure, then let the app read the assessment for you.",
    points: [
      "Choose the grade, subject, and your state, then check the standards this assessment should assess. California Kindergarten through Grade 8 is built in; any other state or grade is retrieved with AI the first time and saved to your library.",
      "Teach the same course to several periods? Tick the other classes under Use this assessment in. The questions and key are shared; each class keeps its own student work.",
      "Upload the blank assessment as a PDF or photo, or paste the questions. The questions are read into the assessment automatically. You never retype them.",
      "On 1. Assessment review, check each question’s standard, skill, DOK, and Costa’s level. Confirm clear matches together, or open a question to adjust it.",
      "The Standards report tab shows coverage of your intended standards and suggests how to strengthen weak questions.",
    ],
    tip: "If the questions look incomplete after upload, use Read questions from document on the first tab to run the reader again.",
    actions: [{ label: "New assessment", href: "/scan" }],
  },
  {
    title: "Confirm the answer key",
    video: "answer-key",
    where: "Assessment → 2. Answer key",
    lead: "Grading only begins after you confirm the key, so the comparison is always against your answers.",
    points: [
      "Use Upload answer key or Photograph key. The answers are read into the numbered list automatically.",
      "Prefer typing? Paste a numbered key, or edit any answer in place.",
      "Press Confirm answer key. If you change an answer later, affected student answers reopen for review.",
    ],
    actions: [{ label: "Open assessments", href: "/assessments" }],
  },
  {
    title: "Add student work",
    video: "student-work",
    where: "Assessment → 3. Student work",
    lead: "Scan the class, check the names, then grade one question at a time.",
    points: [
      "Press Scan student work and photograph each page. Tap Next student between students, and Finished when the class is done.",
      "Already have photos or a scanned stack? Open More options to choose files or import them.",
      "The app reads the name on each paper. Check the matches before grading.",
      "In Grade by question, students who reached the same answer are grouped together, so you decide each group once.",
      "Missing and uncertain answers wait for you. Print individual reports from Student Reports.",
    ],
    tip: "A flagged answer is a prompt to look, not a verdict. Your confirmation is what becomes evidence.",
    actions: [{ label: "Open assessments", href: "/assessments" }],
  },
  {
    title: "See the whole class",
    video: "whole-class",
    where: "Classes → open a class",
    lead: "Confirmed answers become dated evidence for each standard, and that evidence carries from assessment to assessment.",
    points: [
      "Open a student to see mastery by standard, progress over time, and your notes.",
      "Switch to Mastery levels to see the class in four levels, or Shared skill gaps to see who needs the same standard.",
      "Four levels: Beginning 0–59% (reteach and support), Approaching 60–79%, Proficient 80–89%, Exceeding 90–100% (extension), on the score rounded to the nearest whole percent, so 59.5% shows as 60% and is Approaching. Only full marks show as 100%. A student's level on a standard uses the three latest observations and is named once there are three; until then the score is coloured by its range but marked “Building evidence”. Writing and Standards-Based tests keep their 0–4 levels: a 2 of 4 is Approaching, a 3 is Proficient, 3.5 and up is Exceeding.",
    ],
    actions: [{ label: "Open the roster", href: "/students" }],
  },
  {
    title: "Plan the reteach lesson",
    video: "reteach",
    where: "Lesson Planning",
    lead: "Choose a different way to teach the skill, generate a full plan, and keep it where you can find it.",
    points: [
      "Start from a missed problem, a shared skill gap, or a student’s standards report. The student, standard, and observations carry over.",
      "Pick Visual, Hands-on, or Auditory. Read the Teaching approach tab first to see how the three differ.",
      "Press Generate an AI lesson plan to build a complete plan around the approach you chose: objective, materials, timed phases, five practice tasks, and an exit ticket.",
      "Edit anything in the plan, then Save to lesson plans. Saved plans live on the Saved lesson plans tab.",
      "After teaching, record the exit ticket results. Mastery updates for every student in the group.",
    ],
    tip: "Seven Grade 4 standards include a prepared lesson that works without AI. Every other standard uses the AI plan builder or your own resources.",
    actions: [
      { label: "Open lesson plans", href: "/lessons" },
      { label: "Teaching resources", href: "/resources" },
    ],
  },
];

const legend = [
  {
    icon: House,
    name: "Overview",
    text: "Your next useful action, assessments in progress, and saved lesson plans.",
  },
  {
    icon: Files,
    name: "Assessments",
    text: "Every assessment with its answer key, student work, and standards report in one place.",
  },
  {
    icon: BookOpen,
    name: "Lesson Planning",
    text: "Build a reteach lesson for a student or group, then keep it on your saved plans.",
  },
  {
    icon: Users,
    name: "Classes",
    text: "Every period with its roster, mastery by standard, performance bands, and shared skill gaps.",
  },
  {
    icon: Library,
    name: "Standards",
    text: "California K-8 built in, every other state retrieved on request, plus your district standards.",
  },
  {
    icon: Settings,
    name: "Settings",
    text: "Color themes, gentler motion, your name, AI connection, export, and deletion.",
  },
];

export default function GuideView() {
  const { go, aiReady } = useTeacher();
  return (
    <>
      <PageTitle
        eyebrow="START HERE"
        title="How to use GradeLume"
        description="Follow one assessment from your standards to the next lesson. Six steps, in the order you’ll do them."
      >
        <Action onClick={() => go("/scan")}>
          <Files size={16} />
          Start an assessment
        </Action>
      </PageTitle>
      <WalkthroughReplay />
      <div className="guide-intro">
        <section className="panel">
          <h2>The whole workflow at a glance</h2>
          <p>
            Choose the standards you’re teaching, upload the assessment, confirm
            your answer key, scan the class’s work, grade it question by
            question, and choose a reteach lesson for the gap you
            found. Every confirmed answer becomes evidence that follows the
            student from assessment to assessment.
          </p>
          <div className="guide-path">
            {steps.map((step, index) => (
              <button
                key={step.title}
                type="button"
                onClick={() =>
                  document
                    .getElementById("guide-step-" + (index + 1))
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
              >
                <span className="num">{index + 1}</span>
                {step.title}
              </button>
            ))}
          </div>
        </section>
        <section className="panel">
          <h2>Good to know</h2>
          <div className="guide-step">
            <ol>
              <li>
                You stay in control. Every suggestion, from the standard a
                question measures to whether an answer is correct, waits for
                your confirmation.
              </li>
              <li>
                {aiReady
                  ? "AI reading is connected. Uploaded documents, answer keys, and student pages are read automatically for your review."
                  : "AI reading is not connected yet. Typed PDFs are still read automatically; photographs need manual entry until the app owner adds the AI key under Settings."}
              </li>
              <li>
                Use aliases for students where you can. Your classes and
                documents are private to your account.
              </li>
              <li>
                Make it yours under Settings: ten color themes, from Pine and
                Ocean to Blossom and Slate.
              </li>
              <li>
                Export a copy of your workspace or delete everything from
                Settings whenever you need to.
              </li>
            </ol>
          </div>
        </section>
      </div>
      <div className="guide-steps">
        {steps.map((step, index) => (
          <section
            className="panel guide-step"
            id={"guide-step-" + (index + 1)}
            key={step.title}
          >
            <span className="guide-step-number">{index + 1}</span>
            <div>
              <h2>{step.title}</h2>
              <span className="guide-where">
                <ArrowRight size={13} />
                {step.where}
              </span>
              <p className="lead">{step.lead}</p>
              {/* Made by scripts/tutorials. Nothing downloads until Play. */}
              <video
                className="guide-video"
                controls
                playsInline
                preload="none"
                poster={"/tutorials/" + step.video + "-poster.jpg"}
                aria-label={"Video: " + step.title}
              >
                <source src={"/tutorials/" + step.video + ".mp4"} type="video/mp4" />
                <track kind="captions" srcLang="en" label="English" src={"/tutorials/" + step.video + ".vtt"} />
              </video>
              <ol>
                {step.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ol>
              {step.tip && (
                <div className="guide-tip">
                  <Lightbulb size={16} />
                  <span>{step.tip}</span>
                </div>
              )}
              <div className="guide-actions">
                {step.actions.map((action) => (
                  <Action
                    key={action.href}
                    variant="secondary small"
                    onClick={() => go(action.href)}
                  >
                    {action.label}
                    <ArrowRight size={14} />
                  </Action>
                ))}
              </div>
            </div>
          </section>
        ))}
      </div>
      <div className="guide-section">
        <h2>Where things live</h2>
        <p>The navigation on the left, in the order you’ll use it.</p>
        <div className="guide-legend">
          {legend.map((entry) => (
            <div key={entry.name}>
              <span className="soft-icon">
                <entry.icon size={19} />
              </span>
              <div>
                <strong>{entry.name}</strong>
                <span>{entry.text}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="guide-section">
        <h2>Three shortcuts worth knowing</h2>
        <div className="guide-legend">
          <div>
            <span className="soft-icon">
              <Camera size={19} />
            </span>
            <div>
              <strong>Photograph from your phone</strong>
              <span>
                Every upload button has a Take a photo option, so you can
                capture an answer key or a student’s page without a scanner.
              </span>
            </div>
          </div>
          <div>
            <span className="soft-icon">
              <ClipboardCheck size={19} />
            </span>
            <div>
              <strong>Confirm the clear ones together</strong>
              <span>
                Both the question review and the student review offer a
                one-click confirmation for suggestions that match with high
                confidence.
              </span>
            </div>
          </div>
          <div>
            <span className="soft-icon">
              <ShieldCheck size={19} />
            </span>
            <div>
              <strong>Provisional until complete</strong>
              <span>
                A student’s score stays labeled <Pill>Provisional</Pill> until
                every answer is confirmed, so partial reviews never look final.
              </span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
