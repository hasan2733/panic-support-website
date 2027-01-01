import { act, fireEvent, render, screen } from "@testing-library/react";
import type { User } from "firebase/auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { useAuth } from "./context/AuthContext";
import {
  __resetActiveDataScopeForTests,
  activateDataScope,
} from "./lib/dataStores";
import {
  clearRoutineCache,
  readRoutineLog,
  writeRoutineItems,
} from "./lib/routine";

vi.mock("./context/AuthContext", () => ({
  AuthProvider: ({ children }: { children: import("react").ReactNode }) =>
    children,
  useAuth: vi.fn(),
}));

vi.mock("./context/AppearanceContext", () => {
  const appearance = () => ({
    theme: "day",
    fontSize: "normal",
    accent: "sage",
    readingSpacing: "default",
    setTheme: vi.fn(),
    setFontSize: vi.fn(),
    setAccent: vi.fn(),
    setReadingSpacing: vi.fn(),
    lowStimulation: false,
    setLowStimulation: vi.fn(),
  });
  return {
    AppearanceProvider: ({
      children,
    }: {
      children: import("react").ReactNode;
    }) => children,
    // AppHeader reads the theme for its day/night toggle; PanicMode
    // reads low-stimulation through the optional hook (#375).
    useAppearance: appearance,
    useAppearanceOptional: appearance,
  };
});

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
// F25 FeatureFlagsProvider lazy-loads Firestore only when signed in;
// keep that subscription hermetic (never emits, cached/default flags).
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  where: vi.fn(() => ({})),
  onSnapshot: vi.fn(() => () => {}),
}));
vi.mock("./lib/firestore", () => ({ db: {} }));
vi.mock("./lib/adminSync", () => ({
  syncOwnDirectorySummary: vi.fn(),
}));
const pin = vi.hoisted(() => ({ locked: false }));
vi.mock("./lib/pinLock", () => ({
  PIN_LOCK_EVENT: "psw-pin-lock",
  clearPin: vi.fn(),
  hasPin: () => pin.locked,
  isPinIdleExpired: () => false,
  isUnlockedForSession: () => !pin.locked,
  lockNow: vi.fn(),
  markUnlocked: vi.fn(),
  touchPinActivity: vi.fn(),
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
    roleProfile: null,
    roleLoading: false,
    updateRoleProfile: async () => {},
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
    window.history.replaceState({}, "", "/");
    localStorage.clear();
    sessionStorage.clear();
    __resetActiveDataScopeForTests();
    clearRoutineCache(null);
    clearRoutineCache("user-a");
    pin.locked = false;
    setAuthState();
  });


  function seedGuestMedicineDueNow() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    localStorage.setItem("psw_guest_mode", "1");
    writeRoutineItems(
      [
        {
          id: "guest-med-1",
          name: "GuestSecretTablet",
          type: "medicine",
          times: [`${hh}:${mm}`],
          food: null,
          days: [],
          enabled: true,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          scheduleVersion: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      null,
      { sync: false },
    );
  }

  it("due banner clears on scope change and logs nothing into the next scope", async () => {
    seedGuestMedicineDueNow();
    setAuthState({ loading: false });
    render(<App />);
    expect(
      await screen.findByText("GuestSecretTablet", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    // Account switch / sign-in activates a new data scope: the
    // previous scope's medicine name must leave the screen.
    act(() => activateDataScope("user-a"));
    expect(screen.queryByText("GuestSecretTablet")).not.toBeInTheDocument();
    expect(readRoutineLog(null)).toHaveLength(0);
    expect(readRoutineLog("user-a")).toHaveLength(0);
  });

  it("due banner Taken logs into the scope it fired in", async () => {
    seedGuestMedicineDueNow();
    setAuthState({ loading: false });
    render(<App />);
    expect(
      await screen.findByText("GuestSecretTablet", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Taken" }));
    expect(readRoutineLog(null)).toHaveLength(1);
    expect(readRoutineLog(null)[0].status).toBe("taken");
    expect(readRoutineLog("user-a")).toHaveLength(0);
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

      fireEvent.click(screen.getAllByRole("button", { name: /More options — reach someone/ })[0]);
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

describe("App offline-first Calm space access", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/");
    localStorage.clear();
    sessionStorage.clear();
    __resetActiveDataScopeForTests();
    setAuthState(); // loading: auth has not resolved (slow/offline start)
  });

  it("offers Calm space while auth is still loading, no sign-in needed", async () => {
    render(<App />);
    fireEvent.click(
      screen.getByRole("button", { name: "I need calm space now" }),
    );
    expect(
      await screen.findByRole("dialog", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Call 999/ })).toBeInTheDocument();
  });

  it("/?panic=1 opens guest Calm space immediately and cleans the URL", async () => {
    window.history.replaceState({}, "", "/?panic=1");
    render(<App />);
    expect(
      await screen.findByRole("dialog", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(window.location.search).toBe("");
    expect(sessionStorage.getItem("psw_panic_intent")).toBe("1");
  });

  it("reload with saved panic intent reopens Calm space (offline)", async () => {
    sessionStorage.setItem("psw_panic_intent", "1");
    render(<App />);
    expect(
      await screen.findByRole("dialog", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Call 999/ })).toBeInTheDocument();
  });

  it("quick-exit dialog focuses Return, locks scroll, traps Tab, closes on Escape, and restores focus", async () => {
    setAuthState({ loading: false });
    localStorage.setItem("psw_guest_mode", "1");
    localStorage.setItem(
      "psw_calm_setup",
      JSON.stringify({
        plan: [],
        cardMessage: "",
        preferNonBreathing: false,
        sensory: {
          reduceMotion: false,
          largeText: false,
          highContrast: false,
          minimalWords: false,
          noSound: false,
        },
        discreet: true,
      }),
    );
    document.body.style.overflow = "";
    render(<App />);
    await screen.findByRole("heading", { name: "Today" }, { timeout: 5000 });
    fireEvent.click(
      screen.getAllByRole("button", { name: "My calm plan" })[0],
    );
    const qeBtn = await screen.findByRole(
      "button",
      { name: "Quick exit" },
      { timeout: 5000 },
    );
    qeBtn.focus();
    fireEvent.click(qeBtn);

    const dialog = await screen.findByRole("dialog", { name: "A quiet page" });
    const ret = screen.getByRole("button", { name: "Return" });
    expect(dialog).toBeInTheDocument();
    expect(ret).toHaveFocus();
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.keyDown(ret, { key: "Tab" });
    expect(ret).toHaveFocus();
    fireEvent.keyDown(ret, { key: "Tab", shiftKey: true });
    expect(ret).toHaveFocus();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "A quiet page" }),
    ).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe("");
    expect(qeBtn).toHaveFocus();
  });
});

describe("TG-02 PIN-lock companion gate", () => {
  it("locked signed-in deep link cannot reach companion or private data", async () => {
    pin.locked = true;
    window.history.replaceState({}, "", "/?companion=1");
    localStorage.setItem("psw_companion_choice_user-a", "joya");
    setAuthState({
      loading: false,
      user: {
        uid: "user-a",
        email: "a@example.com",
        emailVerified: true,
        providerData: [{ providerId: "password" }],
        displayName: "PrivateNameXYZ",
      } as never,
    });
    render(<App />);
    // PIN screen (lazy) or its tel:999 fallback; never companion.
    expect(
      await screen.findByRole("link", { name: /999/ }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Joya|Joy|AI companion/i)).toBeNull();
    expect(document.body.textContent).not.toContain("PrivateNameXYZ");
    expect(document.querySelectorAll('a[href="tel:999"]').length).toBeGreaterThan(0);
  });
});

describe("companion on/off gate (#209)", () => {
  it("enabled:false blocks the ?companion=1 deep link, shell still works", async () => {
    window.history.replaceState({}, "", "/?companion=1");
    localStorage.setItem("psw_guest_mode", "1");
    localStorage.setItem(
      "psw_companion_prefs",
      JSON.stringify({ enabled: false }),
    );
    setAuthState({ loading: false, user: null });
    render(<App />);
    // Guest shell renders (chat/nav reachable); companion never opens.
    expect(
      await screen.findByRole("button", { name: /Settings/i }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /AI companion/i })).toBeNull();
    expect(screen.queryByText(/Meet Joya and Joy/i)).toBeNull();
  });
});
