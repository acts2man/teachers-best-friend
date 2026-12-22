import type { NextConfig } from "next";

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

/**
 * A test copy (a pull request's preview, or any Netlify build that is not the
 * live site) must not reach the live database. Netlify gives every build the
 * same keys, so the address is taken out here: Next writes NEXT_PUBLIC_ values
 * into both the server and browser code at build time, and this one leads
 * nowhere. A test copy shows its pages; nobody can sign in to it.
 * components/test-copy-notice.tsx says so on the page.
 */
const testCopy = Boolean(process.env.NETLIFY) && process.env.CONTEXT !== "production";
if (testCopy) process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test-copy.invalid";

const nextConfig: NextConfig = {
  // Netlify sets COMMIT_REF, BRANCH and CONTEXT during the build, not in the
  // function runtime, so /api/version read them as null. next.config runs at
  // build time, so inlining them here is what actually gets the value into the
  // deployed bundle. Without this the endpoint answers "what is deployed?"
  // with a shrug, which is the question it exists to answer.
  env: {
    COMMIT_REF: process.env.COMMIT_REF ?? "",
    BRANCH: process.env.BRANCH ?? "",
    CONTEXT: process.env.CONTEXT ?? "",
    BUILD_TIME: new Date().toISOString(),
    TEST_COPY: testCopy ? "1" : "",
    // The one address the app is allowed to serve from (lib/canonical-host.ts).
    // Inlined here at build time for the same reason CONTEXT is: the host guard
    // runs both server-side (proxy.ts, guardOrigin) and in the browser (the
    // on-load canonical redirect), and both must read the same value. Must be
    // set at build scope in Netlify, alongside CONTEXT. Empty is handled as
    // "fail loud in production" -- see hostRefusal().
    CANONICAL_HOST: process.env.CANONICAL_HOST ?? "",
  },
  // Netlify only: the ChatGPT Sites build may be shown inside another page.
  // No other site may put this app in a frame (an admin button could be clicked
  // through one), and a page address -- which can carry a student id -- is not
  // sent on to other sites.
  async headers() {
    if (!process.env.NETLIFY) return [];
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  /**
   * Redirects here run BEFORE routing, so a source that matches a real page
   * shadows it completely -- the page is built, deployed, and never reached.
   *
   * That is exactly what happened to /signup. This list carried
   * { source: "/signup", destination: "/login" } from 2026-09-14, back when
   * there was no sign-up page and /login was the whole story. When
   * app/signup/page.tsx was added it never rendered in production: the live
   * site answered GET /signup?plan=tier1 with a 307 to /login?plan=tier1, so
   * a teacher who picked a paid plan arrived in SIGN-IN mode with their choice
   * silently dropped.
   *
   * tests/next-config-redirects.test.mjs now fails if any source here matches
   * a page.tsx or route.ts under app/, so this cannot be reintroduced quietly.
   */
  async redirects() {
    return [
      // Student work now lives inside each assessment. There is no app/review,
      // so this shadows nothing.
      { source: "/review", destination: "/assessments", permanent: false },
    ];
  },
  webpack(config, { isServer }) {
    if (isServer) {
      // Workers bindings are loaded on demand by teacher-server. Keep this
      // runtime-only module out of the native Next.js server bundle so that
      // importing an API route does not crash deployment or page collection.
      config.externals.push({ "cloudflare:workers": "commonjs cloudflare:workers" });
    }
    return config;
  },
};

export default nextConfig;
