/**
 * Self-selected faith / reflection path (issue #350), replacing the
 * Islam-only opt-in gate (#125) with a neutral chooser.
 *
 * Nothing is pre-selected: faithChoice is null until the user picks
 * Islam, Hinduism, Christianity, or secular/agnostic reflection
 * themselves. A pre-#350 Islamic opt-in still reads as 'islam',
 * because that user explicitly chose it. Religion is never inferred.
 *
 * The choice is stored ONLY in this device's localStorage, scoped per
 * account, and is never synced or shared (see lib/faithChoice.ts).
 * General motivational content stays completely separate.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  DATA_SCOPE_CHANGED_EVENT,
  getActiveDataScope,
  type DataScope,
} from '../lib/dataStores';
import {
  FAITH_CHOICE_CHANGED_EVENT,
  faithChoiceStorageKey,
  legacyIslamicComfortStorageKey,
  readFaithChoice,
  readFaithChoiceState,
  writeFaithChoice,
  type FaithChoice,
} from '../lib/faithChoice';

export const ISLAMIC_COMFORT_STORAGE_KEY = 'psw_islamic_comfort_opt_in';

/**
 * Account-scoped key; the guest scope keeps the historical key.
 * One account's choice never shows faith content to another account
 * (or a guest) on the same device.
 */
export const islamicComfortStorageKey = (
  scope: DataScope = getActiveDataScope(),
) => legacyIslamicComfortStorageKey(scope);

interface FaithChoiceValue {
  /** Null until the user self-selects; nothing is pre-selected. */
  faithChoice: FaithChoice | null;
  /** True while an encrypted saved choice is still decrypting (#512):
   *  faithChoice reads null meanwhile — never a guessed/pre-selected
   *  path — and the chooser disables input until it lands. */
  faithChoicePending: boolean;
  setFaithChoice: (choice: FaithChoice | null) => void;
  /** Back-compat: true only when the chosen path is Islam. */
  optedIn: boolean;
  setOptedIn: (optedIn: boolean) => void;
}

const IslamicComfortContext = createContext<FaithChoiceValue | null>(null);

export function readIslamicComfortOptIn(
  scope: DataScope = getActiveDataScope(),
): boolean {
  return readFaithChoice(scope) === 'islam';
}

export function IslamicComfortProvider({ children }: { children: ReactNode }) {
  const [choiceState, setChoiceState] = useState(() => readFaithChoiceState());
  const faithChoice = choiceState.choice;

  // Account switch / sign-out, cross-tab change, delete-all, or an
  // import: re-read the current scope's choice so a previous
  // account's (or a deleted) choice never carries over.
  useEffect(() => {
    const refresh = () => setChoiceState(readFaithChoiceState());
    const onStorage = (e: StorageEvent) => {
      if (
        e.key === null ||
        e.key === faithChoiceStorageKey() ||
        e.key === islamicComfortStorageKey()
      ) {
        refresh();
      }
    };
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, refresh);
    window.addEventListener(FAITH_CHOICE_CHANGED_EVENT, refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, refresh);
      window.removeEventListener(FAITH_CHOICE_CHANGED_EVENT, refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setFaithChoice = useCallback((next: FaithChoice | null) => {
    writeFaithChoice(next);
    setChoiceState({ choice: next, pending: false });
  }, []);

  const setOptedIn = useCallback(
    (next: boolean) => {
      if (next) {
        setFaithChoice('islam');
      } else if (readFaithChoice() === 'islam') {
        setFaithChoice(null);
      }
    },
    [setFaithChoice],
  );

  return (
    <IslamicComfortContext.Provider
      value={{
        faithChoice,
        faithChoicePending: choiceState.pending,
        setFaithChoice,
        optedIn: faithChoice === 'islam',
        setOptedIn,
      }}
    >
      {children}
    </IslamicComfortContext.Provider>
  );
}

export function useIslamicComfort(): FaithChoiceValue {
  const value = useContext(IslamicComfortContext);
  if (value) return value;
  // Safe fallback for isolated renders/tests: nothing chosen by
  // default, and picking a path still records it on this device.
  const { choice: faithChoice, pending: faithChoicePending } =
    readFaithChoiceState();
  return {
    faithChoice,
    faithChoicePending,
    setFaithChoice: (next: FaithChoice | null) => writeFaithChoice(next),
    optedIn: faithChoice === 'islam',
    setOptedIn: (next: boolean) => {
      if (next) writeFaithChoice('islam');
      else if (readFaithChoice() === 'islam') writeFaithChoice(null);
    },
  };
}
