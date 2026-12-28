"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import SiteModal from "../site/SiteModal";
import { api } from "../videos/api";
import { ProfileForm } from "./EditProfile";

export type GateProfile = { name: string | null; phone: string | null; email: string | null };

/** Pages that stay readable without a complete profile: the policies behind the form, and unsubscribing. */
const OPEN_PAGES = ["/privacy", "/terms", "/risk-disclaimer", "/newsletter/unsubscribe"];

/**
 * "Complete your profile": wraps the website pages and asks a signed-in member for their name and phone number until both
 * are saved. It can't be closed, only filled in or logged out of. `profile` is null when there's nothing to ask (signed
 * out, or complete). This is a prompt, not access control: the member APIs don't check it.
 */
export default function ProfileGate({ profile, children }: { profile: GateProfile | null; children: React.ReactNode }) {
  const pathname = usePathname();
  const needed = !!profile && !OPEN_PAGES.includes(pathname);
  // The modal is a portal, so it opens after hydration.
  const [mounted, setMounted] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => setMounted(true), []);
  const open = needed && mounted;

  async function logOut() {
    setLeaving(true);
    await api("/api/member/logout", {}).catch(() => {});
    window.location.assign("/");
  }

  return (
    <>
      {/* The page behind can't be clicked or tabbed into while the popup is up. */}
      <div inert={open} data-profile-gate={needed ? "" : undefined}>
        {children}
      </div>
      <SiteModal open={open} title="Complete your profile" dismissible={false}>
        {profile && (
          <>
            <p className="-mt-3 mb-5 text-[15px] leading-relaxed text-body">Add your name and phone number to continue.</p>
            {profile.email && (
              <div className="mb-4 rounded-xl bg-soft px-4 py-3 text-sm">
                <span className="block text-xs text-muted">Email</span>
                <span className="block truncate font-medium text-ink">{profile.email}</span>
              </div>
            )}
            {/* A full reload, so every part of the page sees the saved profile. */}
            <ProfileForm name={profile.name} phone={profile.phone} submitLabel="Save and continue" onSaved={() => window.location.reload()} />
            <div className="mt-5 flex items-center justify-center gap-4 text-sm text-muted">
              <a href="/privacy" target="_blank" rel="noopener" className="transition-colors hover:text-ink">
                Privacy policy
              </a>
              <button type="button" onClick={logOut} disabled={leaving} className="transition-colors hover:text-ink disabled:opacity-55">
                {leaving ? "Logging out" : "Log out"}
              </button>
            </div>
          </>
        )}
      </SiteModal>
    </>
  );
}
