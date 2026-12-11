import React from "react";
import { LogOut, UserCheck } from "lucide-react";
import type { NavTab } from "../types/nexus";
import { useAuth } from "../contexts/AuthContext";
import { isFirebaseConfigured } from "../config/firebase";

interface NavbarProps {
  tab: NavTab;
  onChangeTab: (tab: NavTab) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ tab, onChangeTab }) => {
  const { user, setAuthModalOpen, logout } = useAuth();

  return (
    <header className="hd">
      <button
        type="button"
        onClick={() => onChangeTab("home")}
        className="brand border-0 bg-transparent p-0 text-left"
      >
        <span className="logo">N</span>
        <span className="t">NEXUS</span>
      </button>

      <div className="flex items-center gap-2.5">
        <nav className="tabs" aria-label="Main">
          <button
            type="button"
            className={tab === "home" ? "on" : ""}
            onClick={() => onChangeTab("home")}
          >
            Home
          </button>
          <button
            type="button"
            className={tab === "over" ? "on" : ""}
            onClick={() => onChangeTab("over")}
          >
            Overview
          </button>
          <button
            type="button"
            className={tab === "dash" ? "on" : ""}
            onClick={() => onChangeTab("dash")}
          >
            Dashboard
          </button>
        </nav>

        {user ? (
          <div className="flex items-center gap-1.5">
            <span
              className="hidden items-center gap-1.5 rounded-full border border-[#222229] bg-[#050507cc] px-3 py-1.5 text-xs text-[#dbe2ea] md:inline-flex"
              title={user.email || "Signed in"}
            >
              <UserCheck className="h-3.5 w-3.5 text-[#34d399]" />
              <span className="max-w-[110px] truncate">
                {user.displayName || user.email?.split("@")[0] || "Account"}
              </span>
            </span>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#222229] bg-[#050507cc] text-[#8b94a0] transition hover:border-[#ff5d73]/60 hover:text-white"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : isFirebaseConfigured ? (
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="hidden rounded-full border border-[#222229] bg-[#050507cc] px-3.5 py-2 text-xs font-semibold text-[#8b94a0] transition hover:border-[#38e0ff]/60 hover:text-white sm:inline-flex"
            title="Optional: Sign in to sync across devices"
          >
            Sign in
          </button>
        ) : null}
      </div>
    </header>
  );
};
