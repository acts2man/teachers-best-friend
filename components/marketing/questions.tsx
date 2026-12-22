/** Questions and answers that open and close without any script. */
export function Questions({ items }: { items: [string, string][] }) {
  return (
    <div className="m-faq">
      {items.map(([q, a], i) => (
        <details key={q} open={i === 0}>
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
    </div>
  );
}
