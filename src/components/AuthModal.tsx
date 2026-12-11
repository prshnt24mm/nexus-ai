import React, { useState } from "react";
import { X, Mail, Lock, User as UserIcon, ShieldCheck, AlertCircle } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { isFirebaseConfigured } from "../config/firebase";

export const AuthModal: React.FC = () => {
  const { authModalOpen, setAuthModalOpen, signInWithGoogle, signInWithEmail, registerWithEmail } =
    useAuth();
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!authModalOpen || !isFirebaseConfigured) return null;

  const formatAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || "";
    if (code === "auth/operation-not-allowed") {
      return "This sign-in method is unavailable right now. Please try another method.";
    }
    if (code === "auth/invalid-credential" || code === "auth/wrong-password") {
      return "Invalid email or password. Please check your credentials and try again.";
    }
    if (code === "auth/email-already-in-use") {
      return "An account with this email already exists. Switch to Sign In instead.";
    }
    if (code === "auth/weak-password") {
      return "Password must be at least 6 characters.";
    }
    if (code === "auth/popup-closed-by-user") {
      return "Sign-in popup was closed before completing.";
    }
    return err instanceof Error ? err.message : "Authentication failed.";
  };

  const handleGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "signin") {
        await signInWithEmail(email, password);
      } else {
        await registerWithEmail(name, email, password);
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Sign in to NEXUS AI"
    >
      <div className="nx-card relative w-full max-w-md border border-[#2a2c36] bg-[#090a0f] p-6">
        <button
          type="button"
          onClick={() => setAuthModalOpen(false)}
          className="absolute top-4 right-4 rounded-lg border border-[#222229] bg-[#121217] p-1.5 text-[#8b94a0] transition hover:border-[#38e0ff] hover:text-white"
          aria-label="Close sign in dialog"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-5 flex items-center gap-3">
          <div className="logo font-bold">N</div>
          <div>
            <h2 className="text-xl font-bold text-white">Sign in to NEXUS AI</h2>
            <p className="text-xs text-[#8b94a0]">
              Private per-user Firestore workspace &amp; vector index
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={handleGoogle}
          className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-black transition hover:bg-[#e7f7ff] disabled:opacity-50"
        >
          <ShieldCheck className="h-4 w-4 text-[#0b5cff]" />
          Continue with Google
        </button>

        <div className="my-5 flex items-center gap-3 text-xs text-[#8b94a0]">
          <div className="h-px flex-1 bg-[#222229]" />
          <span>or use email &amp; password</span>
          <div className="h-px flex-1 bg-[#222229]" />
        </div>

        <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl border border-[#222229] bg-[#050507] p-1">
          <button
            type="button"
            onClick={() => {
              setMode("signin");
              setError(null);
            }}
            className={`rounded-lg py-1.5 text-xs font-semibold transition ${
              mode === "signin" ? "bg-[#1a1c24] text-white" : "text-[#8b94a0] hover:text-white"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError(null);
            }}
            className={`rounded-lg py-1.5 text-xs font-semibold transition ${
              mode === "register" ? "bg-[#1a1c24] text-white" : "text-[#8b94a0] hover:text-white"
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "register" && (
            <label className="block">
              <span className="mb-1 block text-xs text-[#8b94a0]">Full Name</span>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[#8b94a0]" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="nx-input w-full pl-9 text-sm"
                />
              </div>
            </label>
          )}

          <label className="block">
            <span className="mb-1 block text-xs text-[#8b94a0]">Email Address</span>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[#8b94a0]" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="nx-input w-full pl-9 text-sm"
              />
            </div>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs text-[#8b94a0]">Password</span>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[#8b94a0]" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="nx-input w-full pl-9 text-sm"
              />
            </div>
          </label>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-[#ff5d73]/40 bg-[#ff5d73]/10 p-3 text-xs text-[#ffb3be]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ff5d73]" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="nx-go mt-2 w-full py-2.5 text-sm"
          >
            {busy ? "Please wait..." : mode === "signin" ? "Sign In" : "Create Account"}
          </button>
        </form>
      </div>
    </div>
  );
};
