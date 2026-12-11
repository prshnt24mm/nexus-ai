import React, { Suspense, lazy, useState } from "react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { AuthProvider } from "./contexts/AuthContext";
import { NexusDataProvider, useNexusData } from "./contexts/NexusDataContext";
import { BackgroundEffects } from "./components/BackgroundEffects";
import { Navbar } from "./layouts/Navbar";
import { HomePage } from "./pages/HomePage";
import type { FeatureId, NavTab } from "./types/nexus";
import { NEXUS_FEATURES } from "./utils/featureCatalog";

const OverviewPage = lazy(() =>
  import("./pages/OverviewPage").then((m) => ({ default: m.OverviewPage }))
);
const DashboardPage = lazy(() =>
  import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage }))
);
const WorkspaceModal = lazy(() =>
  import("./components/WorkspaceModal").then((m) => ({ default: m.WorkspaceModal }))
);
const AuthModal = lazy(() =>
  import("./components/AuthModal").then((m) => ({ default: m.AuthModal }))
);
const NexusIntro = lazy(() =>
  import("./components/NexusIntro").then((m) => ({ default: m.NexusIntro }))
);

const ViewFallback: React.FC = () => (
  <div className="flex min-h-[60vh] items-center justify-center pt-[104px] text-xs text-[#8b94a0]">
    Loading workspace...
  </div>
);

const QUICK_ACTIONS: Array<{ icon: string; label: string; feat: FeatureId }> = [
  { icon: "⬆", label: "Upload", feat: "docs" },
  { icon: "＋", label: "New chat", feat: "chat" },
  { icon: "⌕", label: "Research", feat: "lab" },
  { icon: "✎", label: "Study", feat: "study" },
  { icon: "▣", label: "Collection", feat: "cols" },
  { icon: "◔", label: "Analytics", feat: "an" },
];

const NexusShell: React.FC = () => {
  const { toastMessage } = useNexusData();

  const [tab, setTab] = useState<NavTab>("home");
  const [activeFeature, setActiveFeature] = useState<FeatureId | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sweepKey, setSweepKey] = useState(0);
  const [introOpen, setIntroOpen] = useState(() => {
    try {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
      window.sessionStorage.setItem("nexus_intro_seen", "1");
      return true;
    } catch {
      return true;
    }
  });

  const handleChangeTab = (next: NavTab) => {
    setActiveFeature(null);
    setDrawerOpen(false);
    setTab(next);
    setSweepKey((k) => k + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleOpenFeature = (feat: FeatureId) => {
    setActiveFeature(feat);
    setDrawerOpen(false);
  };

  return (
    <div className="relative min-h-screen text-[#f3f5f8]">
      {sweepKey > 0 && <div key={sweepKey} id="nxsw" className="go" aria-hidden="true" />}
      <BackgroundEffects />
      <Navbar tab={tab} onChangeTab={handleChangeTab} />

      {/* Main Active View */}
      <main>
        {tab === "home" && (
          <HomePage
            key={introOpen ? "home-under-intro" : "home-after-intro"}
            onNavigate={handleChangeTab}
            onOpenFeature={handleOpenFeature}
          />
        )}
        {tab === "over" && (
          <Suspense fallback={<ViewFallback />}>
            <OverviewPage onNavigate={handleChangeTab} onOpenFeature={handleOpenFeature} />
          </Suspense>
        )}
        {tab === "dash" && (
          <Suspense fallback={<ViewFallback />}>
            <DashboardPage onOpenFeature={handleOpenFeature} />
          </Suspense>
        )}
      </main>

      {/* Exact nexus-final.html Footer */}
      <footer className="ft">
        <span>
          <b>NEXUS</b> RAG AI
        </span>
        <span className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setIntroOpen(true)}
            className="nx-chip text-xs"
          >
            ▶ Replay intro
          </button>
          <span>Answers you can check.</span>
        </span>
      </footer>

      {/* Corner Popup & FAB (visible on Overview and Dashboard just like nexus-final.html) */}
      {tab !== "home" && drawerOpen && (
        <div className="cp" role="menu" aria-label="Quick actions and features">
          <h3 className="mb-2.5 text-[13px] text-[#8b94a0]">Quick actions</h3>
          <div className="qa">
            {QUICK_ACTIONS.map((qa) => (
              <button
                key={qa.label}
                type="button"
                onClick={() => handleOpenFeature(qa.feat)}
              >
                <span>{qa.icon}</span>
                {qa.label}
              </button>
            ))}
          </div>

          <h3 className="mb-2.5 text-[13px] text-[#8b94a0]">All features</h3>
          <div className="flex flex-wrap gap-1.5">
            {NEXUS_FEATURES.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => handleOpenFeature(f.id)}
                className="nx-chip text-xs"
              >
                {f.icon} {f.title}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleChangeTab("over")}
              className="nx-chip text-xs"
            >
              Overview
            </button>
          </div>
        </div>
      )}

      {tab !== "home" && (
        <button
          type="button"
          onClick={() => setDrawerOpen((o) => !o)}
          className="fab"
          aria-label="More features"
          aria-expanded={drawerOpen}
        >
          ✦
        </button>
      )}

      {/* Modals & Overlays */}
      {activeFeature && (
        <Suspense fallback={null}>
          <WorkspaceModal
            activeFeature={activeFeature}
            onSelectFeature={setActiveFeature}
            onClose={() => setActiveFeature(null)}
          />
        </Suspense>
      )}
      <Suspense fallback={null}>
        <AuthModal />
      </Suspense>
      {introOpen && (
        <Suspense fallback={null}>
          <NexusIntro open={introOpen} onFinish={() => setIntroOpen(false)} />
        </Suspense>
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-7 left-1/2 z-[140] -translate-x-1/2 rounded-full border border-[#38e0ff]/45 bg-[#121217] px-5 py-2.5 text-sm text-[#f3f5f8] shadow-[0_12px_40px_rgba(0,0,0,0.75)]"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <NexusDataProvider>
          <NexusShell />
        </NexusDataProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
