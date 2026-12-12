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
    sendVerificationEmail: async () => {},
    reloadUser: async () => {},
    logOut: async () => {},
    resetPassword: async () => {},
    updateNickname: async () => {},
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
      await screen.findByRole("heading", { name: "You are safe." }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Breathing guide" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Start breathing guide" }),
    ).toBeInTheDocument();
  });

  it("shows the authenticated user name on the dashboard", () => {
    setAuthState({
      user: {
        uid: "test-user",
        displayName: "Test User",
        email: "test@example.com",
      } as User,
      loading: false,
    });
    render(<App />);

    expect(
      screen.getByRole("heading", { name: "Test User" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "What do you need?" }),
    ).toBeInTheDocument();
  });
});
