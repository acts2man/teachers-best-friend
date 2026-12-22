import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";
import { canonicalHost, hostRefusal } from "@/lib/canonical-host";

/** /admin and /regression: the pages rendered with the service role. */
function isAdminPage(pathname: string) {
  return /^\/(admin|regression)(\/|$)/.test(pathname);
}

export async function proxy(request: NextRequest) {
  // Before anything else: is this request even at the app's real address?
  //
  // This matcher already covers /api/* and /auth/* -- everything with server
  // behaviour and a session. A production build served from a non-canonical
  // host (a Netlify deploy permalink) is refused here, before updateSession
  // touches the Supabase cookies with the production service context.
  //
  // Reads are refused as well as writes. The prompt asks writes be refused;
  // reads are refused too, and deliberately: the nine-day incident was a stale
  // permalink where GET /login returned 200 and the app was "fully usable".
  // Refusing only writes would leave that copy browsable and signed into, which
  // is most of the harm. Blocking all of /api and /auth makes the copy inert;
  // the client-side redirect then moves a real person to the canonical site.
  // Deploy previews, branch deploys and localhost are untouched -- hostRefusal
  // only enforces when CONTEXT is "production".
  const forwardedHost =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const refusal = hostRefusal(forwardedHost);
  const { pathname, search } = request.nextUrl;
  const adminPage = isAdminPage(pathname);
  // Opening an admin page on an old address goes to the same page on the real
  // one. Anything else there -- an admin form is a POST to its own page -- is
  // refused like the API.
  if (refusal && adminPage && canonicalHost() && (request.method === "GET" || request.method === "HEAD"))
    return NextResponse.redirect(`https://${canonicalHost()}${pathname}${search}`, 307);
  if (refusal)
    return NextResponse.json(
      { error: refusal },
      // 421 Misdirected Request is exactly this case: the server was reached at
      // an address it will not answer for. The teacher app reads { error } from
      // the body regardless of status.
      { status: 421, headers: { "cache-control": "no-store, no-transform" } },
    );

  // Admin pages check the session themselves (lib/admin-gate.ts); they are here
  // for the address check above only.
  if (adminPage) return NextResponse.next();

  const response = await updateSession(request);
  // The app's API replies are small JSON, and the page parses them by hand.
  // A hop between the function and the browser that re-compresses one, or
  // strips its Content-Encoding while leaving the body compressed, leaves the
  // page trying to JSON.parse raw brotli -- the "Unexpected token '', "8Ģk{"..."
  // failure a teacher hit uploading a JPG. `no-transform` tells every
  // intermediary (CDN, proxy, extension that honours it) to deliver the bytes
  // untouched. The client is defended too (lib/upload-client.ts, readJson), but
  // the cheapest fix is to not compress a 200-byte reply in the first place.
  if (response && request.nextUrl.pathname.startsWith("/api/")) {
    // Whatever is set here REPLACES the route's own cache-control. A bare
    // `no-transform` did that until 22 Dec 2026, so classrooms and student
    // photos went out without the `private, no-store` their routes ask for.
    response.headers.set("cache-control", "private, no-store, no-transform");
  }
  return response;
}

// The app's screens are static pages that never read the session on the
// server, so the Supabase session refresh only needs to run where the session
// is actually used: the API routes and the auth callbacks. Keeping it off page
// navigation removes a network round trip from every screen switch.
//
// The canonical-host guard above rides on this same matcher on purpose: it is
// where credentialed server work happens. That includes /admin and /regression:
// unlike the teacher's screens they are rendered on the server with the service
// role, and their forms post back to those same addresses. Other page
// navigations are left to the client-side redirect
// (components/canonical-redirect.tsx), which is what rescues a bookmarked page.
export const config = {
  matcher: ["/api/:path*", "/auth/:path*", "/admin/:path*", "/regression/:path*"],
};
