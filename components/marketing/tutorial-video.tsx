/* Made by scripts/tutorials, filmed on the sample class. Nothing downloads until Play. */
export function TutorialVideo({ name, label }: { name: string; label: string }) {
  return (
    <video className="m-video" controls playsInline preload="none" poster={`/tutorials/${name}-poster.jpg`} aria-label={label}>
      <source src={`/tutorials/${name}.mp4`} type="video/mp4" />
      <track kind="captions" srcLang="en" label="English" src={`/tutorials/${name}.vtt`} />
    </video>
  );
}
