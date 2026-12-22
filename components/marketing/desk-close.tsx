import Image from "next/image";
import Link from "next/link";

/** The last section before the footer on the home and teacher pages. */
export function DeskClose() {
  return (
    <section className="m-desk">
      <div className="m-desk-words">
        <h2>There’s a stack on your desk right now.</h2>
        <Link className="m-btn" href="/signup">Start with that one</Link>
        <p>36 pages free every month. No card, and no student names needed.</p>
      </div>
      <div className="m-desk-photo">
        <Image
          src="/images/marking-work.png"
          alt="A teacher’s hands marking a stack of student writing with a pencil, beside a rubric"
          fill
          sizes="(max-width: 900px) 100vw, 50vw"
        />
      </div>
    </section>
  );
}
