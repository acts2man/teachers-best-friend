"use client";
import { readJson } from "@/lib/utils";
import { withWorkspaceDefaults } from "@/lib/workspace-safety";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { describeFailure } from "@/lib/connection";
import { navigate } from "@/lib/navigate";
import { useUpdateAvailable } from "@/lib/app-version";
import { installAppEventLogging } from "@/lib/app-events-client";
import {
  House,
  ScanLine,
  FileText,
  Users,
  Library,
  LibraryBig,
  Settings,
  ArrowRight,
  Plus,
  ChevronDown,
  HelpCircle,
  Headset,
  Check,
  LoaderCircle,
  ShieldCheck,
  BookOpen,
  LayoutDashboard,
} from "lucide-react";
import {
  SidebarProvider,
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarFooter,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Toaster, toast } from "sonner";
import { catalogFor } from "@/lib/teacher-catalog";
import { createClient as createBrowserSupabase } from "@/lib/supabase/client";
import { assessmentInClass } from "@/lib/teacher-classes";
import { withLastWorkedOn } from "@/lib/last-worked-on";
import { workspaceForSave } from "@/lib/workspace-size";
import { frameworkOptions } from "@/lib/states";
import type { Workspace } from "@/lib/teacher-types";
import { ViewAsPicker } from "./teacher-view-as";
import { TeacherContext } from "./teacher-context";
import { Pick, Action, Modal, Pill } from "./teacher-shared";
import HomeView from "./teacher-home";
import GuideView from "./teacher-guide";
import { AssessmentView } from "./teacher-assessments";
import { LibraryView } from "./teacher-library";
import { ClassesView } from "./teacher-classes";
import { ScanView } from "./teacher-scan";
import {
  StandardsView,
  DiagnosticsView,
  StudentsView,
} from "./teacher-insights";
import { ReteachView, ResourcesView, SettingsView, LESSONS_FRESH_KEY, LESSONS_MENU_TAP, LESSON_GENERATING_EVENT } from "./teacher-planning";
import { SupportView } from "./teacher-support";
import { StudentReportsView } from "./student-reports";
import { ClassGradingModeField } from "./grading-mode-choice";
import type { GradingMode } from "@/lib/grading-mode";
import { BillingView } from "./teacher-billing";
import {
  fetchQuota,
  quotaLevel,
  SCAN_COMPLETE_EVENT,
  type Quota,
} from "@/lib/quota-client";
// Ricky's menu (23 Oct 2026): New Assessment on top (the button above this
// list), then these, in this order. Every page that left the menu stays one
// tap away: All assessments from Overview and the Assessment Library, the
// roster and Class insights from Classes (tests/menu.test.mjs).
const nav = [
  { id: "home", label: "Overview", icon: House },
  { id: "library", label: "Assessment Library", icon: LibraryBig },
  { id: "classes", label: "Classes", icon: Users },
  { id: "lessons", label: "Lesson Planning", icon: BookOpen },
  { id: "reports", label: "Student Reports", icon: FileText },
];
/** The menu item lit for a screen that is not in the menu itself. */
const navFor: Record<string, string> = { assessments: "library", students: "classes", diagnostics: "classes" };
const libraryNav = [
  { id: "standards", label: "Standards", icon: Library },
  { id: "guide", label: "How to use", icon: HelpCircle },
];
type WorkspaceSnapshot = {
  workspace: Workspace;
  revision: number;
  aiReady: boolean;
  authProvider: "chatgpt" | "supabase";
  fetchedAt: number;
  impersonating: { teacherEmail: string } | null;
};

// Keep the authoritative workspace alive while Next.js moves between pages.
// A hard refresh intentionally starts empty so stale sample data never flashes.
let workspaceSnapshot: WorkspaceSnapshot | null = null;
// Re-check the server only when the in-memory copy is older than this, or when
// the tab comes back into focus after being away. Switching screens reuses the
// copy already in memory instead of downloading the whole workspace again.
const STALE_AFTER_MS = 2 * 60 * 1000;
const isStale = () =>
  !workspaceSnapshot || Date.now() - workspaceSnapshot.fetchedAt > STALE_AFTER_MS;
// Screens reached from buttons rather than sidebar links, prefetched once so
// they open as quickly as the sidebar destinations.
const prefetchRoutes = [
  "/assessments",
  "/library",
  "/lessons",
  "/classes",
  "/students",
  "/reports",
  "/scan",
  "/standards",
  "/settings",
  "/guide",
  "/resources",
  "/support",
];

/**
 * Tells a teacher when the app they are looking at is behind the one being
 * served, and reloads on their word rather than ours.
 *
 * Never automatic. A reload in the middle of scanning a class would throw away
 * the pages they have queued, and a fix they did not ask for is not worth the
 * work they did. The scan draft survives a reload, but a half-typed answer or
 * an unsaved review does not, so the timing stays theirs.
 */
function UpdateBanner() {
  const stale = useUpdateAvailable();
  if (!stale) return null;
  return (
    <div className="update-banner" role="status">
      <span>
        There&rsquo;s a newer version of the app. Reload when you&rsquo;re at a good
        stopping point — anything you&rsquo;ve saved is safe.
      </span>
      <button onClick={() => window.location.reload()}>Reload now</button>
    </div>
  );
}

export default function TeacherApp({ view }: { view: string }) {
  // Seed from the module-level snapshot that survives client-side navigation.
  // These are lazy initializers on purpose: React calls them once, on the
  // first render of this component, which is exactly the "read it at mount"
  // behaviour the old `useRef(workspaceSnapshot).current` was reaching for --
  // without reading a ref during render, which React 19 does not guarantee is
  // stable and which the compiler flags.
  const [w, setW] = useState<Workspace | null>(
    () => workspaceSnapshot?.workspace ?? null,
  );
  const [revision, setRevision] = useState(() => workspaceSnapshot?.revision ?? 0);
  const [loaded, setLoaded] = useState(() => Boolean(workspaceSnapshot));
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [aiReady, setAiReady] = useState(
    () => workspaceSnapshot?.aiReady ?? false,
  );
  const [authProvider, setAuthProvider] = useState<"chatgpt" | "supabase">(
    () => workspaceSnapshot?.authProvider ?? "chatgpt",
  );
  const [isAdmin, setIsAdmin] = useState(false);
  const [canViewAs, setCanViewAs] = useState(false);
  const [impersonating, setImpersonating] = useState<{
    teacherEmail: string;
  } | null>(() => workspaceSnapshot?.impersonating ?? null);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [grade, setGrade] = useState("4");
  const [framework, setFramework] = useState("California");
  // A new class's grading mode, chosen once (Ricky, 27 Oct 2026).
  const [mode, setMode] = useState<GradingMode>("percentage");
  // Optimistic sidebar highlight. Records which view we were on when the link
  // was clicked, so the highlight expires by derivation the moment the new
  // page arrives -- no effect, and no window where the highlight outlives the
  // navigation it belonged to.
  const [pending, setPending] = useState<{ from: string; to: string } | null>(
    null,
  );
  const [quota, setQuota] = useState<Quota | null>(null);
  const [leaving, setLeaving] = useState(false);
  // A lesson generate is running (the planner tells us via a window event).
  // While it is, the classroom switcher is locked: switching classes
  // mid-generate spent the credit and dropped the lesson (Ricky, 7 Nov 2026).
  const [lessonGenerating, setLessonGenerating] = useState(false);
  const router = useRouter();

  /**
   * Leave a "view as" session.
   *
   * Deliberately a fetch to a route handler rather than a server action: the
   * banner renders on /app and /[view], which are force-static, and an action
   * POST to a prerendered route came back out of the cache with the exit
   * silently not applied. The navigation is a full page load so nothing of the
   * viewed teacher's workspace survives in memory.
   */
  async function stopViewing() {
    setLeaving(true);
    try {
      await fetch("/api/impersonation", {
        method: "DELETE",
        cache: "no-store",
      });
    } catch {
      // The cookie is cleared server-side even on an error path; if the
      // request never landed at all the reload below just re-renders the
      // banner, which is recoverable. Either way, leave.
    }
    window.location.href = "/admin/accounts";
  }
  async function reload() {
    try {
      const r = await fetch("/api/workspace", { cache: "no-store" });
      if (r.status === 401) {
        const next = window.location.pathname + window.location.search;
        router.replace("/login?next=" + encodeURIComponent(next));
        return;
      }
      const d = await readJson(r);
      if (!r.ok) throw new Error(d.error);
      const nextSnapshot: WorkspaceSnapshot = {
        workspace: withWorkspaceDefaults(d.workspace),
        revision: d.revision,
        aiReady: Boolean(d.aiReady),
        authProvider: d.authProvider || "chatgpt",
        fetchedAt: Date.now(),
        impersonating: d.impersonating ?? null,
      };
      workspaceSnapshot = nextSnapshot;
      setW(nextSnapshot.workspace);
      setRevision(nextSnapshot.revision);
      setAiReady(nextSnapshot.aiReady);
      setAuthProvider(nextSnapshot.authProvider);
      setImpersonating(nextSnapshot.impersonating);
      setLoaded(true);
      // Cleared on success rather than on entry: clearing it up front made a
      // failing reload blank the message and then restore it a moment later.
      setError("");
    } catch (e) {
      setError(
        describeFailure(e, "Your classroom couldn’t be loaded."),
      );
    }
  }
  // What breaks on a teacher's device is recorded (app_events) with the route,
  // viewport, browser and build, instead of reaching us only as a description.
  useEffect(() => installAppEventLogging(), []);
  // Listen for the planner's "a lesson is being written" signal (item 9).
  useEffect(() => {
    const onGenerating = (e: Event) => setLessonGenerating(Boolean((e as CustomEvent).detail));
    window.addEventListener(LESSON_GENERATING_EVENT, onGenerating);
    return () => window.removeEventListener(LESSON_GENERATING_EVENT, onGenerating);
  }, []);
  useEffect(() => {
    // reload() awaits the fetch before it touches state, so nothing is set
    // synchronously here and no cascading render results. The rule cannot see
    // through an async function to determine that.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isStale()) reload();
    for (const route of prefetchRoutes) router.prefetch(route);
    const onFocus = () => {
      if (document.visibilityState === "visible" && isStale()) reload();
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    // The /admin link is shown only when the signed-in profile has
    // is_admin = true. Read with the user's own session: RLS lets a user
    // select their own profiles row. The database's is_admin() check still
    // guards every admin page, so this is display-only.
    if (authProvider !== "supabase") return;
    let cancelled = false;
    (async () => {
      try {
        const supabase = createBrowserSupabase();
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) return;
        const { data } = await supabase
          .from("profiles")
          .select("is_admin, is_app_manager")
          .eq("id", auth.user.id)
          .maybeSingle();
        if (!cancelled) {
          setIsAdmin(Boolean(data?.is_admin));
          // Mirrors can_impersonate() in the database, which is the real gate
          // on every impersonation call. This only decides whether the
          // sidebar control is rendered.
          setCanViewAs(
            Boolean(data?.is_admin) || Boolean(data?.is_app_manager),
          );
        }
      } catch {
        // Not signed in or Supabase is not configured: no admin link.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authProvider]);
  // The scan meter. Plans only exist on the Supabase deployment, so the
  // ChatGPT Sites host simply never shows one. Re-read after every analysis
  // (analyzeRequest announces it) so the count a teacher sees is the count
  // the server would enforce.
  useEffect(() => {
    if (authProvider !== "supabase") return;
    let cancelled = false;
    const read = async () => {
      const next = await fetchQuota();
      if (!cancelled) setQuota(next);
    };
    read();
    window.addEventListener(SCAN_COMPLETE_EVENT, read);
    return () => {
      cancelled = true;
      window.removeEventListener(SCAN_COMPLETE_EVENT, read);
    };
  }, [authProvider]);
  useEffect(() => {
    document.documentElement.classList.toggle(
      "reduce-motion",
      w?.settings.reduceMotion ?? false,
    );
    document.documentElement.dataset.theme = w?.settings.theme || "pine";
  }, [w?.settings.reduceMotion, w?.settings.theme]);

  if (!w) {
    return <WorkspaceLoading error={error} retry={reload} />;
  }

  async function save(next: Workspace, message?: string) {
    if (!loaded) {
      toast.error("Wait for your classroom to load before saving.");
      return false;
    }
    // Viewing another teacher's account is read-only. The server refuses these
    // writes anyway (writingTeacherId in lib/teacher-server.ts); stopping here
    // turns a 403 into a plain explanation, and keeps the refusal identical
    // across all of the save() call sites without touching any of them.
    if (impersonating) {
      toast.error(
        "You’re viewing " +
          impersonating.teacherEmail +
          "’s account, so changes are turned off. Stop viewing to make changes of your own.",
      );
      return false;
    }
    if (lock.current) {
      // A class-set scoring run holds the lock during each per-student PUT (it
      // is free during the long scoring calls in between). Wait a moment and
      // retry rather than dropping the teacher's own save silently (SF4).
      for (let i = 0; i < 8 && lock.current; i++)
        await new Promise((r) => setTimeout(r, 250));
      if (lock.current) {
        toast.error("Still saving — try again in a moment.");
        return false;
      }
    }
    // Where the teacher is goes with the save: Overview's "Pick up where you
    // left off" (lib/last-worked-on.ts). No save of its own.
    next = withLastWorkedOn(next, view, window.location.search);
    lock.current = true;
    setBusy(true);
    try {
      const r = await fetch("/api/workspace", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace: workspaceForSave(next), revision }),
      });
      const d = await readJson(r);
      if (!r.ok) throw new Error(d.error);
      workspaceSnapshot = {
        workspace: next,
        revision: d.revision,
        aiReady,
        authProvider,
        fetchedAt: Date.now(),
        impersonating,
      };
      setW(next);
      setRevision(d.revision);
      if (message) toast.success(message);
      return true;
    } catch (e) {
      toast.error(
        describeFailure(e, "Changes couldn’t be saved."),
      );
      return false;
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  /**
   * The latest workspace and revision the server has acknowledged, read from
   * the module-level snapshot that every save() and reload() keeps current.
   * The writing class-set loop reads this before each per-student save so it
   * rebases onto whatever the teacher saved in between (a rubric edit) instead
   * of a stale starting copy.
   */
  function latestSaved(): { workspace: Workspace; revision: number } {
    return {
      workspace: workspaceSnapshot?.workspace ?? w!,
      revision: workspaceSnapshot?.revision ?? revision,
    };
  }

  /**
   * A save used ONLY by the writing class-set loop. It differs from save() in
   * two ways the loop needs and nothing else should want:
   *   - it sends the revision the caller passes (the one the PREVIOUS loop save
   *     returned), so the loop's rapid sequential saves chain instead of
   *     409-ing on the render-closure revision; and
   *   - it returns the new revision and the saved workspace, so the loop can
   *     rebase its next student onto the latest state.
   * save() itself is untouched: every other call site still sends the closure
   * revision and a second tab still 409s. A genuinely stale loop save (another
   * tab moved the server on) still comes back `conflict`, and the loop reloads
   * and re-folds onto the latest rather than overwriting it.
   */
  async function saveWriting(
    next: Workspace,
    sendRevision: number,
    message?: string,
  ): Promise<
    | { ok: true; revision: number; workspace: Workspace }
    | { ok: false; reason: "locked" | "conflict" | "error" }
  > {
    // Tell the teacher why, rather than stopping the run silently (SF5).
    if (!loaded) {
      toast.error("Wait for your classroom to load before saving.");
      return { ok: false, reason: "error" };
    }
    if (impersonating) {
      toast.error(
        "You’re viewing " +
          impersonating.teacherEmail +
          "’s account, so changes are turned off. Stop viewing to make changes of your own.",
      );
      return { ok: false, reason: "error" };
    }
    // A teacher save already in flight holds the lock; the loop waits and
    // retries rather than clobbering it (and rather than failing silently).
    if (lock.current) return { ok: false, reason: "locked" };
    next = withLastWorkedOn(next, view, window.location.search);
    lock.current = true;
    setBusy(true);
    try {
      const r = await fetch("/api/workspace", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace: workspaceForSave(next), revision: sendRevision }),
      });
      const d = await readJson(r);
      if (r.status === 409) return { ok: false, reason: "conflict" };
      if (!r.ok) throw new Error(d.error);
      workspaceSnapshot = {
        workspace: next,
        revision: d.revision,
        aiReady,
        authProvider,
        fetchedAt: Date.now(),
        impersonating,
      };
      setW(next);
      setRevision(d.revision);
      if (message) toast.success(message);
      return { ok: true, revision: d.revision, workspace: next };
    } catch (e) {
      toast.error(describeFailure(e, "Changes couldn’t be saved."));
      return { ok: false, reason: "error" };
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  // Every view derives from the active classroom, so a workspace with no
  // classes cannot be rendered at all. Before this guard the line below read
  // `classroom.id` off undefined and threw, leaving a blank page with no way
  // out — which is exactly where an admin "reset this teacher" used to land
  // the account. Offer to rebuild instead of crashing.
  if (w.classes.length === 0) {
    return (
      <EmptyWorkspace
        busy={busy}
        onCreate={() =>
          save(
            {
              ...w,
              classes: [
                {
                  id: "my-class",
                  name: "My classroom",
                  grade: 4,
                  framework: "California",
                  demo: false,
                },
              ],
              activeClassId: "my-class",
            },
            "Your classroom is ready.",
          )
        }
      />
    );
  }
  const classroom =
      w.classes.find((c) => c.id === w.activeClassId) || w.classes[0],
    students = w.students.filter((s) => s.classId === classroom.id),
    assessments = w.assessments.filter((a) =>
      assessmentInClass(a, classroom.id),
    ),
    catalog = catalogFor(w, classroom.grade, classroom.framework);
  const value = {
    w,
    classroom,
    students,
    assessments,
    catalog,
    loaded,
    busy,
    aiReady,
    // Viewing another teacher's account. Screens use it to hide controls that
    // would only fail: the server refuses every write for the whole session.
    readOnly: Boolean(impersonating),
    quota,
    refreshQuota: () =>
      window.dispatchEvent(new Event(SCAN_COMPLETE_EVENT)),
    save,
    saveWriting,
    latestSaved,
    reload,
    go: (url: string) => {
      // A move to the bare /lessons from another screen is a non-deliberate
      // entry (a shortcut, a guide link): flag it fresh so the force-static
      // router's stale ?lesson= is stripped on the next mount rather than
      // re-opening the last lesson (review of #216). A deliberate open carries
      // a param (?lesson=/?standard=/…), and a reset already on /lessons is a
      // same-route pushState -- neither flags fresh.
      try {
        const u = new URL(url, window.location.href);
        if (u.pathname === "/lessons" && !u.search && window.location.pathname !== "/lessons")
          sessionStorage.setItem(LESSONS_FRESH_KEY, "1");
      } catch {
        // no URL/sessionStorage (SSR, private mode): the "New lesson plan"
        // button is still the manual way back to the Start panel.
      }
      navigate(router, url);
    },
  };
  const shownView = pending && pending.from === view ? pending.to : view;
  const litNav = navFor[shownView] ?? shownView;
  const title =
    [
      ...nav,
      ...libraryNav,
      { id: "scan", label: "New assessment" },
      { id: "assessments", label: "Assessments" },
      { id: "students", label: "Roster" },
      { id: "billing", label: "Plan and billing" },
      { id: "settings", label: "Settings" },
      { id: "support", label: "Support" },
      { id: "resources", label: "Teaching resources" },
      { id: "diagnostics", label: "Class insights" },
    ].find((n) => n.id === shownView)?.label || "Overview";
  async function createClass() {
    if (!w || !name.trim()) return;
    const id = crypto.randomUUID();
    if (
      await save(
        {
          ...w,
          classes: [
            ...w.classes,
            {
              id,
              name: name.trim(),
              grade: Number(grade),
              framework,
              demo: false,
              gradingMode: mode,
            },
          ],
          activeClassId: id,
        },
        name.trim() + " is ready. Add its roster next.",
      )
    ) {
      setCreateOpen(false);
      setName("");
      setMode("percentage");
      router.push("/students");
    }
  }
  return (
    <TeacherContext.Provider value={value}>
      {impersonating && (
        <div className="impersonation-banner" role="status">
          <ShieldCheck size={16} />
          <span>
            Viewing <strong>{impersonating.teacherEmail}</strong>’s
            workspace as an app manager. This is read-only — saving,
            uploading and scanning are turned off until you stop viewing.
          </span>
          <button type="button" onClick={stopViewing} disabled={leaving}>
            {leaving ? "Leaving…" : "Stop viewing"}
          </button>
        </div>
      )}
      <SidebarProvider
        style={{ "--sidebar-width": "238px" } as React.CSSProperties}
        className={w.settings.reduceMotion ? "reduce-motion" : ""}
      >
        <CloseMobileMenuOnNavigate />
        <Sidebar className="app-sidebar">
          <SidebarHeader className="brand-area">
            <Link href="/app" className="brand">
              <span className="brand-mark">
                <img
                  src="/brand/teacher-book.png"
                  alt=""
                  width="44"
                  height="44"
                />
              </span>
              <span>
                a teacher’s
                <span>
                  best friend<span className="brand-dot">.</span>
                </span>
              </span>
            </Link>
          </SidebarHeader>
          <SidebarContent className="side-content">
            <button className="new-scan" onClick={() => router.push("/scan")}>
              <ScanLine size={18} />
              New assessment
              <Plus size={16} />
            </button>
            <QuotaMeter quota={quota} />
            <div className="nav-label">YOUR WORKSPACE</div>
            <SidebarMenu>
              {nav.map((n) => (
                <SidebarMenuItem key={n.id}>
                  <SidebarMenuButton
                    asChild
                    isActive={litNav === n.id}
                    className="nav-link"
                  >
                    <Link
                      href={n.id === "home" ? "/app" : "/" + n.id}
                      onClick={(e) => {
                        setPending({ from: view, to: n.id });
                        // A plain Lesson Planning menu tap must start fresh, not
                        // re-open the lesson the force-static router kept on the
                        // /lessons URL (Ricky, 17 Nov 2026).
                        if (n.id === "lessons") {
                          // Already on /lessons: the view does not remount
                          // (key=view+class is unchanged), so the fresh flag
                          // would never be read. Keep the URL off the router's
                          // stale ?lesson= and tell the mounted lessons view to
                          // return to Start in place -- it asks first if there
                          // is unsaved work (review of #216).
                          if (view === "lessons") {
                            e.preventDefault();
                            window.dispatchEvent(new Event(LESSONS_MENU_TAP));
                            return;
                          }
                          // Coming from another view: it remounts, and reads the
                          // flag on mount to drop the stale param. Only a menu
                          // tap sets it; opening a lesson deliberately never does.
                          try {
                            sessionStorage.setItem(LESSONS_FRESH_KEY, "1");
                          } catch {
                            // no sessionStorage (private mode): the New lesson
                            // plan button is still there as the manual way out.
                          }
                        }
                      }}
                    >
                      <n.icon size={19} />
                      <span>{n.label}</span>
                      {litNav === n.id && (
                        <span className="nav-active-dot" />
                      )}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
            <div className="nav-label library-label">YOUR TOOLKIT</div>
            <SidebarMenu>
              {libraryNav.map((n) => (
                <SidebarMenuItem key={n.id}>
                  <SidebarMenuButton
                    asChild
                    isActive={shownView === n.id}
                    className="nav-link"
                  >
                    <Link href={"/" + n.id} onClick={() => setPending({ from: view, to: n.id })}>
                      <n.icon size={18} />
                      <span>{n.label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarContent>
          <SidebarFooter className="side-footer">
            <Link href="/settings" className="footer-link">
              <Settings size={18} />
              Settings
            </Link>
            <Link href="/support" className="footer-link">
              <Headset size={18} />
              Support
            </Link>
            {isAdmin && (
              <Link href="/admin" className="footer-link">
                <LayoutDashboard size={18} />
                Admin
              </Link>
            )}
            {canViewAs && !impersonating && <ViewAsPicker />}
            {authProvider === "supabase" && (
              <form action="/auth/signout" method="post">
                <button className="footer-link" type="submit">
                  <ShieldCheck size={18} />
                  Sign out
                </button>
              </form>
            )}
            <div className="teacher-account">
              <span className="account-avatar">
                {(w.settings.teacherName || "Teacher").slice(0, 1)}
              </span>
              <div>
                <strong>
                  {w.settings.teacherName || "Your teaching space"}
                </strong>
                <span>Personal workspace</span>
              </div>
              <ShieldCheck size={16} />
            </div>
            <nav className="footer-legal" aria-label="Policies">
              <Link href="/legal/privacy">Privacy</Link>
              <Link href="/legal/student-data-privacy">Student data</Link>
              <Link href="/legal/how-we-use-ai">How we use AI</Link>
              <Link href="/legal/terms">Terms</Link>
            </nav>
          </SidebarFooter>
        </Sidebar>
        <div className="app-main">
          <header className="topbar">
            <div className="breadcrumb">
              <SidebarTrigger className="mobile-menu" />
              <span>My classroom</span>
              <span className="breadcrumb-slash">/</span>
              <strong>{title}</strong>
            </div>
            <div className="topbar-right">
              {loaded && (
                <span className="save-indicator">
                  {busy ? (
                    <LoaderCircle size={14} className="spin" />
                  ) : (
                    <Check size={14} />
                  )}
                  <span>{busy ? "Saving" : "Saved"}</span>
                </span>
              )}
              <div className="class-switch">
                <span className="switch-label-text">Classroom</span>
                <Pick
                  label="Switch classroom"
                  value={classroom.id}
                  disabled={lessonGenerating}
                  onChange={(v) =>
                    v === "new"
                      ? setCreateOpen(true)
                      : v === "manage"
                        ? router.push("/classes")
                        : save({ ...w, activeClassId: v })
                  }
                  options={[
                    ...w.classes.map((c) => ({
                      value: c.id,
                      label: c.name + " · Grade " + c.grade,
                    })),
                    { value: "new", label: "+ New class" },
                    { value: "manage", label: "All classes…" },
                  ]}
                />
                {lessonGenerating && (
                  <span className="switch-note" role="status">
                    Your lesson is still being written.
                  </span>
                )}
              </div>
            </div>
          </header>
          <main className="workspace-content" id="main-content">
            <UpdateBanner />
            {error && (
              <div className="error-banner" role="alert">
                <span>{error}</span>
                <button onClick={reload}>Retry</button>
              </div>
            )}
            {classroom.demo && (
              <div className="demo-strip">
                <Pill tone="green">SAMPLE CLASSROOM</Pill>
                <span>
                  Meet the Explorers. All student names and results are
                  fictional.
                </span>
                <button onClick={() => setCreateOpen(true)}>
                  Make it yours
                  <ArrowUpRightIcon />
                </button>
              </div>
            )}
            <div className="view-enter" key={view + "-" + classroom.id}>
              {view === "home" ? (
                <HomeView />
              ) : view === "assessments" ? (
                <AssessmentView />
              ) : view === "library" ? (
                <LibraryView />
              ) : view === "guide" ? (
                <GuideView />
              ) : view === "classes" ? (
                <ClassesView />
              ) : view === "scan" ? (
                <ScanView />
              ) : view === "standards" ? (
                <StandardsView />
              ) : view === "diagnostics" ? (
                <DiagnosticsView />
              ) : view === "students" ? (
                <StudentsView />
              ) : view === "reports" ? (
                <StudentReportsView />
              ) : view === "lessons" ? (
                <ReteachView />
              ) : view === "resources" ? (
                <ResourcesView />
              ) : view === "support" ? (
                <SupportView />
              ) : view === "billing" ? (
                <BillingView />
              ) : (
                <SettingsView />
              )}
            </div>
          </main>
        </div>
      </SidebarProvider>
      {/* Top of the screen, not the bottom: the primary action buttons on
          every form sit at the bottom, and on a phone a bottom toast dropped
          right on top of them -- Ricky kept losing the "confirm" button under a
          success message. A top toast clears the buttons and is the first thing
          the eye lands on after a save. */}
      <Toaster position="top-center" richColors closeButton />
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create a class"
        description="One class per period or group. Each keeps its own students, assessments, and lesson plans."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createClass();
          }}
          className="form-stack"
        >
          <label>
            Class name
            <input
              required
              maxLength={70}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Period 3 · Math"
            />
          </label>
          <label>
            Grade
            <Pick
              label="Grade"
              value={grade}
              onChange={setGrade}
              options={Array.from({ length: 13 }, (_, i) => ({
                value: String(i),
                label: i === 0 ? "Kindergarten" : "Grade " + i,
              }))}
            />
          </label>
          <label>
            Standards
            <Pick
              label="Standards framework"
              value={framework}
              onChange={setFramework}
              options={frameworkOptions(
                w.customStandards.map((s) => s.framework),
              )}
            />
          </label>
          <p className="field-help">
            Choose your state. California Kindergarten through Grade 8 is
            built in; other states and grades are retrieved with AI the first
            time you need them.
          </p>
          <ClassGradingModeField value={mode} onChange={setMode} />
          <Action type="submit" disabled={busy || !name.trim()}>
            Create class
            <ArrowRight size={16} />
          </Action>
        </form>
      </Modal>
    </TeacherContext.Provider>
  );
}
function ArrowUpRightIcon() {
  return <ArrowRight size={14} />;
}

function WorkspaceLoading({
  error,
  retry,
}: {
  error: string;
  retry: () => void;
}) {
  return (
    <div className="workspace-loading" data-state="loading" aria-busy={!error}>
      <aside className="workspace-loading-sidebar" aria-hidden="true">
        <div className="brand workspace-loading-brand">
          <span className="brand-mark">
            <img
              src="/brand/teacher-book.png"
              alt=""
              width="44"
              height="44"
            />
          </span>
          <span>
            a teacher’s
            <span>
              best friend<span className="brand-dot">.</span>
            </span>
          </span>
        </div>
        <div className="workspace-loading-side-block" />
        <div className="workspace-loading-side-line wide" />
        <div className="workspace-loading-side-line" />
        <div className="workspace-loading-side-line" />
        <div className="workspace-loading-side-line short" />
      </aside>
      <section className="workspace-loading-main">
        <div className="workspace-loading-topbar" />
        <div className="workspace-loading-content">
          {error ? (
            <div className="workspace-loading-error" role="alert">
              <h1>Your classroom couldn’t be loaded.</h1>
              <p>{error}</p>
              <button className="action" onClick={retry}>
                Try again
              </button>
            </div>
          ) : (
            <div className="workspace-loading-status" role="status">
              <LoaderCircle className="spin" size={22} />
              <span>Opening your classroom…</span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

/**
 * Shown when the workspace loads but carries no classes — the one state the
 * app cannot render, because every view is scoped to the active classroom.
 * Reachable after an admin reset, or after a teacher deletes their last class
 * in an older client. Recoverable in one click rather than a blank page.
 */
function EmptyWorkspace({
  busy,
  onCreate,
}: {
  busy: boolean;
  onCreate: () => void;
}) {
  return (
    <div className="workspace-loading" data-state="empty">
      <section className="workspace-loading-main">
        <div className="workspace-loading-content">
          <div className="workspace-loading-error" role="status">
            <h1>Let’s set up your first classroom.</h1>
            <p>
              This account has no classes yet. Create one to open your
              workspace — you can rename it, change the grade, and add more
              classes at any time under Classes.
            </p>
            <button className="action" onClick={onCreate} disabled={busy}>
              {busy ? "Creating…" : "Create my classroom"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * Credits left this period, in the sidebar under "New assessment".
 *
 * The meter existed server-side from the start (/api/quota, my_scan_quota)
 * but nothing rendered it, so the first a teacher heard about their limit was
 * a refusal part-way through an upload. Renders nothing at all when there is
 * no meter to show — the ChatGPT Sites host has no plans.
 */
function QuotaMeter({ quota }: { quota: Quota | null }) {
  if (!quota || quota.quota <= 0) return null;
  const level = quotaLevel(quota);
  const pct = Math.min(100, Math.round((quota.used / quota.quota) * 100));
  return (
    <div className="quota-meter" data-level={level}>
      <div className="quota-line">
        <span className="quota-count">
          {level === "out" ? "No credits left" : `${quota.remaining} credits left`}
        </span>
        <span className="quota-of">of {quota.quota}</span>
      </div>
      <div className="quota-track" role="img"
        aria-label={`${quota.used} of ${quota.quota} credits used this period`}>
        <span style={{ width: `${pct}%` }} />
      </div>
      {level !== "ok" && (
        <p className="quota-note">
          {level === "out"
            ? "Your plan’s credits are used up for this period."
            : "You’re close to this period’s limit."}{" "}
          {/* Into the app's own billing page, not a contact form. A teacher
              who is out of scans wants to see what a bigger plan costs, and
              until now the only route was writing to us and waiting. */}
          <Link href="/billing">See plans</Link>
        </p>
      )}
    </div>
  );
}

/**
 * On a phone the menu is a sheet over the screen. A menu link used to leave it
 * open whenever the page did not happen to remount -- tapping "Assessments"
 * from inside an assessment kept the menu covering the screen (#126 review,
 * reproduced at 390 and 412). It now closes on every menu link tap, and on any
 * change of address (a link, Back, a redirect), whatever React keeps mounted.
 */
function CloseMobileMenuOnNavigate() {
  const { setOpenMobile } = useSidebar();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => setOpenMobile(false), [pathname, search, setOpenMobile]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.('[data-mobile="true"] a[href]')) setOpenMobile(false);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [setOpenMobile]);
  return null;
}
