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
  // AppHeader reads the theme for its day/night toggle.
  useAppearance: () => ({
    theme: "day",
    fontSize: "normal",
    setTheme: vi.fn(),
    setFontSize: vi.fn(),
  }),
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
    localStorage.clear();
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
      await screen.findByRole("heading", { name: "One moment at a time." }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Breathing guide" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Start breathing guide" }),
    ).toBeInTheDocument();
  });

  it("lets a guest into the full shell without an account", async () => {
    setAuthState({ loading: false });
    render(<App />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Continue as guest — no account needed",
      }),
    );

    // Dashboard renders in guest mode with a visible Sign in button,
    // and the choice persists for the next reload.
    expect(
      await screen.findByRole("heading", { name: "Today" }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Mood faces save to an account/)).toBeInTheDocument();
    expect(localStorage.getItem("psw_guest_mode")).toBe("1");
    // Guest-usable tabs are present; account-only ones are labelled.
    expect(screen.getAllByRole("button", { name: "Practice" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Learn" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Chat" }).length).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("button", { name: /sign in to use/ }).length,
    ).toBeGreaterThan(0);
  });

  it("shows guests a sign-in prompt for the journal, with a way back", async () => {
    localStorage.setItem("psw_guest_mode", "1");
    setAuthState({ loading: false });
    render(<App />);
    await screen.findByRole("heading", { name: "Today" }, { timeout: 5000 });

    fireEvent.click(screen.getAllByRole("button", { name: "Notes — sign in to use" })[0]);
    expect(
      await screen.findByRole("heading", {
        name: "Thought journal needs an account",
      }),
    ).toBeInTheDocument();

    // Header and the guest prompt both offer Sign in; either opens auth.
    fireEvent.click(screen.getAllByRole("button", { name: "Sign in" })[0]);
    expect(
      await screen.findByRole("heading", { name: "Panic Support" }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Back to guest mode" }),
    );
    expect(
      await screen.findByRole("heading", {
        name: "Thought journal needs an account",
      }),
    ).toBeInTheDocument();
  });

  it("keeps guest local data when the guest signs in", async () => {
    localStorage.setItem("psw_guest_mode", "1");
    localStorage.setItem("psw_daily_checkins_guest", "guest-checkins");
    localStorage.setItem("psw_trusted_contacts_enc_guest", "guest-contacts");
    setAuthState({ loading: false });
    const { rerender } = render(<App />);
    await screen.findByRole("heading", { name: "Today" }, { timeout: 5000 });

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
    rerender(<App />);
    expect(
      await screen.findByRole("heading", { name: "Test User" }, { timeout: 5000 }),
    ).toBeInTheDocument();
    // Guest-scope data is untouched; only the guest flag clears so a
    // later sign-out lands on the sign-in screen.
    expect(localStorage.getItem("psw_daily_checkins_guest")).toBe("guest-checkins");
    expect(localStorage.getItem("psw_trusted_contacts_enc_guest")).toBe("guest-contacts");
    expect(localStorage.getItem("psw_guest_mode")).toBeNull();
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
      screen.getByRole("heading", { name: "Today" }),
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

    await screen.findByRole("heading", { name: "Today" }, { timeout: 5000 });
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
    await screen.findByRole("heading", { name: "Today" }, { timeout: 5000 });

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
      await screen.findByRole("heading", { name: "Today" }, { timeout: 5000 });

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
        await screen.findByRole("heading", { name: "One moment at a time." }, { timeout: 5000 }),
      ).toBeInTheDocument();
    } finally {
      delete (document as { startViewTransition?: unknown }).startViewTransition;
    }
  });
});
