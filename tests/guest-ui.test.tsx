import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const { authState } = vi.hoisted(() => ({
  authState: {
    authModalOpen: true,
    setAuthModalOpen: vi.fn(),
    signInWithGoogle: vi.fn(),
    signInWithEmail: vi.fn(),
    registerWithEmail: vi.fn(),
  },
}));

vi.mock("../src/contexts/AuthContext", () => ({
  useAuth: () => authState,
}));

vi.mock("../src/config/firebase", () => ({
  isFirebaseConfigured: false,
}));

import { AuthModal } from "../src/components/AuthModal";
import { Navbar } from "../src/layouts/Navbar";

describe("guest authentication UI", () => {
  it("does not show a Firebase warning modal or sign-in prompt when Firebase is unset", () => {
    const modal = renderToStaticMarkup(React.createElement(AuthModal));
    const navbar = renderToStaticMarkup(
      React.createElement(Navbar, { tab: "home", onChangeTab: vi.fn() })
    );

    expect(modal).toBe("");
    expect(navbar).not.toContain("Sign in");
    expect(navbar).not.toContain("Firebase");
  });
});
