/** Says why signing in fails on a test copy of the site. TEST_COPY is set at
 * build time by next.config.ts, which also cuts the copy off from the live
 * database. Renders nothing on the live site or on a developer's machine. */
export function TestCopyNotice() {
  if (!process.env.TEST_COPY) return null;
  return (
    <p role="note" style={{ margin: 0, padding: "8px 16px", background: "#fff3cd", color: "#4d3800", textAlign: "center", fontSize: 14 }}>
      This is a test copy of GradeLume. You can look around, but signing in is turned off here. The
      real one is at <a href="https://gradelume.com" style={{ color: "inherit" }}>gradelume.com</a>.
    </p>
  );
}
