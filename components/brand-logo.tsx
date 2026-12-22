/* The GradeLume logo, everywhere the site shows one. The artwork is dark green,
   so on the dark panels (app sidebar, sign-in, admin) `plate` puts it on white.
   It always keeps its own colors: the workspace color theme does not tint it. */
export function BrandLogo({ plate = false }: { plate?: boolean }) {
  return (
    <span className={plate ? "brand-logo on-dark" : "brand-logo"}>
      <img src="/brand/gradelume-logo.png" alt="GradeLume" width="960" height="224" />
    </span>
  );
}
