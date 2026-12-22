"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/for-teachers", label: "For teachers" },
  { href: "/for-districts", label: "For districts" },
  { href: "/pricing", label: "Pricing" },
];

/* A white bar that floats over every page, so it always reads as its own thing
   whatever color is behind it. Below 900px the links fold into a menu. */
export function SiteHeader() {
  const path = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onResize = () => { if (window.innerWidth > 900) setOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <header className={open ? "m-header is-open" : "m-header"}>
      <div className="m-bar">
        <Link href="/" className="m-brand" onClick={close} aria-label="GradeLume — home">
          <BrandLogo />
        </Link>
        <nav id="m-menu" aria-label="Main">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} onClick={close} aria-current={path === l.href ? "page" : undefined}>{l.label}</Link>
          ))}
          <Link href="/login" className="m-signin" onClick={close}>Sign in</Link>
        </nav>
        <Link href="/signup" className="m-btn m-go" onClick={close}>Start free</Link>
        <button
          type="button"
          className="m-burger"
          aria-expanded={open}
          aria-controls="m-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        </button>
      </div>
    </header>
  );
}
