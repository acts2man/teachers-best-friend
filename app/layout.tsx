import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./onboarding.css";
import { CanonicalRedirect } from "@/components/canonical-redirect";
import { RecoveryRedirect } from "@/components/recovery-redirect";
import { TestCopyNotice } from "@/components/test-copy-notice";
export const metadata:Metadata={title:"GradeLume · Teach with clarity",description:"Review assignments, confirm student answers, and choose focused reteaching.",manifest:"/manifest.webmanifest",icons:{icon:"/brand/gradelume-favicon.png",apple:"/icons/apple-touch-icon.png"},appleWebApp:{capable:true,statusBarStyle:"default",title:"GradeLume"}};
// themeColor belongs on the viewport export in the App Router. The manifest
// (app/manifest.ts) carries the installable-app identity and icons.
export const viewport:Viewport={themeColor:"#233f36"};
export default function RootLayout({children}:Readonly<{children:React.ReactNode}>){return <html lang="en"><body><TestCopyNotice /><CanonicalRedirect /><RecoveryRedirect />{children}</body></html>}
