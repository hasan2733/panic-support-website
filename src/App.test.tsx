import { fireEvent, render, screen } from "@testing-library/react";
import type { User } from "firebase/auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { useAuth } from "./context/AuthContext";

vi.mock("./context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: import("react").ReactNode }) =>
    children,
  useAuth: vi.fn(),
}));

vi.mock("./context/AppearanceContext", () => ({
  AppearanceProvider: ({ children }: { children: import("react").ReactNode }) =>
    children,
}));

vi.mock("./components/EpisodeTracker", () => ({ default: () => null }));
vi.mock("./components/FaithCorner", () => ({ default: () => null }));
vi.mock("./components/LearningLibrary", () => ({ default: () => null }));
vi.mock("./components/PracticeStudio", () => ({ default: () => null }));
vi.mock("./components/Settings", () => ({ default: () => null }));
vi.mock("./components/ThoughtJournal", () => ({ default: () => null }));
vi.mock("./components/AIChat", () => ({ default: () => null }));
vi.mock("./components/EmergencyMap", () => ({ EmergencyMap: () => null }));
vi.mock("./components/EmergencyNotification", () => ({
  EmergencyNotification: () => null,
}));
vi.mock("./hooks/useCollection", () => ({
  useCollection: () => ({ items: [], loading: false, error: "" }),
}));
vi.mock("./hooks/useSiteContent", () => ({
  useSiteContent: () => ({ items: [], loading: false }),
}));
vi.mock("./lib/adminSync", () => ({
  syncOwnDirectorySummary: vi.fn(),
}));
vi.mock("./lib/db", () => ({
  addItem: vi.fn(),
  getUserDoc: vi.fn().mockResolvedValue(null),
  setUserDoc: vi.fn().mockResolvedValue(undefined),
}));

function setAuthState(state: Partial<ReturnType<typeof useAuth>> = {}) {
  vi.mocked(useAuth).mockReturnValue({
    user: null,
    loading: true,
    authError: null,
    signUp: async () => {},
    signIn: async () => {},
    signInWithGithub: async () => {},
    signInWithGithubRedirect: async () => {},
    signInWithGoogle: async () => {},
    sendVerificationEmail: async () => {},
    reloadUser: async () => {},
    logOut: async () => {},
    resetPassword: async () => {},
    updateNickname: async () => {},
    deleteAccount: async () => {},
    ...state,
  });
}

describe("App", () => {
  beforeEach(() => {
    setAuthState();
  });

  it("shows the sign-in screen to signed-out visitors", () => {
    setAuthState({ loading: false });
    render(<App />);

    expect(
      screen.getByRole("heading", { name: "Panic Support" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });

  it("opens guest panic mode with calming content and a breathing button", async () => {
    setAuthState({ loading: false });
    render(<App />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "I need help now — open a calm space without an account",
      }),
    );

    expect(
      await screen.findByRole("heading", { name: "You are safe." }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Breathing guide" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Start breathing guide" }),
    ).toBeInTheDocument();
  });

  it("shows the authenticated user name on the dashboard", async () => {
    setAuthState({
      user: {
        uid: "test-user",
        displayName: "Test User",
        email: "test@example.com",
        emailVerified: true,
        providerData: [{ providerId: "password" }],
      } as User,
      loading: false,
    });
    render(<App />);

    expect(
      await screen.findByRole("heading", { name: "Test User" }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "What do you need?" }),
    ).toBeInTheDocument();
  });

  it("puts the screen name in the tab title as you move around", async () => {
    document.title = "Panic Support — My Recovery Space";
    setAuthState({
      user: {
        uid: "test-user",
        displayName: "Test User",
        email: "test@example.com",
        emailVerified: true,
        providerData: [{ providerId: "password" }],
      } as User,
      loading: false,
    });
    render(<App />);

    await screen.findByRole("heading", { name: "What do you need?" }, { timeout: 5000 });
    expect(document.title).toBe("Panic Support — My Recovery Space");

    fireEvent.click(screen.getAllByRole("button", { name: "Chat" })[0]);
    expect(document.title).toBe("Chat · Panic Support");

    fireEvent.click(screen.getAllByRole("button", { name: "Home" })[0]);
    expect(document.title).toBe("Panic Support — My Recovery Space");
  });

  it("has a skip link that moves focus to the single main landmark", async () => {
    setAuthState({
      user: {
        uid: "test-user",
        displayName: "Test User",
        email: "test@example.com",
        emailVerified: true,
        providerData: [{ providerId: "password" }],
      } as User,
      loading: false,
    });
    render(<App />);
    await screen.findByRole("heading", { name: "What do you need?" }, { timeout: 5000 });

    expect(screen.getAllByRole("main")).toHaveLength(1);
    const skip = screen.getByRole("link", { name: "Skip to main content" });
    expect(skip).toHaveAttribute("href", "#main-content");
    // it is the first focusable element on the page
    const focusable = document.querySelector<HTMLElement>("a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1'])");
    expect(focusable).toBe(skip);

    fireEvent.click(skip);
    expect(screen.getByRole("main")).toHaveFocus();
    expect(window.location.hash).toBe("");
  });

  it("animates tab switches but never Panic or Emergency entry", async () => {
    setAuthState({
      user: {
        uid: "test-user",
        displayName: "Test User",
        email: "test@example.com",
        emailVerified: true,
        providerData: [{ providerId: "password" }],
      } as User,
      loading: false,
    });
    const skipTransition = vi.fn();
    // A transition that stays running until the test ends.
    const start = vi.fn((update: () => void) => {
      update();
      return {
        ready: Promise.resolve(),
        finished: new Promise<void>(() => {}),
        skipTransition,
      };
    });
    Object.assign(document, { startViewTransition: start });
    try {
      render(<App />);
      await screen.findByRole("heading", { name: "What do you need?" }, { timeout: 5000 });

      fireEvent.click(screen.getAllByRole("button", { name: "Chat" })[0]);
      expect(start).toHaveBeenCalledTimes(1);
      expect(skipTransition).not.toHaveBeenCalled();

      fireEvent.click(screen.getAllByRole("button", { name: "Reach someone" })[0]);
      expect(start).toHaveBeenCalledTimes(1);
      expect(skipTransition).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getAllByRole("button", { name: "Calm space" })[0]);
      expect(start).toHaveBeenCalledTimes(1);
      expect(skipTransition).toHaveBeenCalledTimes(2);

      fireEvent.click(screen.getAllByRole("button", { name: "Nearby hospitals" })[0]);
      expect(start).toHaveBeenCalledTimes(1);
      expect(skipTransition).toHaveBeenCalledTimes(3);
      expect(
        await screen.findByRole("heading", { name: "You are safe." }, { timeout: 5000 }),
      ).toBeInTheDocument();
    } finally {
      delete (document as { startViewTransition?: unknown }).startViewTransition;
    }
  });
});
