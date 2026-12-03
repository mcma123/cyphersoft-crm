import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

type AssistantState = {
  /** Right-hand drawer opened by "Ask AI". */
  drawerOpen: boolean;
  /** Small pop-up opened by the floating button. */
  quickOpen: boolean;
  /** Active conversation, shared by the drawer, the pop-up and the full page. Null = new chat. */
  threadId: string | null;
  /** True while a page that renders AppShell (the signed-in app) is mounted. */
  inApp: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
  setQuickOpen: (open: boolean) => void;
  selectThread: (threadId: string | null) => void;
  newConversation: () => void;
  /** Called by AppShell; returns the cleanup. */
  registerAppShell: () => () => void;
};

const AssistantContext = createContext<AssistantState | null>(null);
const THREAD_STORAGE_KEY = "cyphersoft.assistant.threadId";
/** AppShell remounts on every navigation; wait this long before deciding the app page is gone. */
const SHELL_GRACE_MS = 400;

function readStoredThread() {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(THREAD_STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Holds the assistant's UI state above the router so it survives page changes (every page renders
 * its own AppShell). Mounted once in src/routes/__root.tsx.
 */
export function AssistantProvider({ children }: { children: ReactNode }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [quickOpen, setQuickOpenState] = useState(false);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [shellCount, setShellCount] = useState(0);
  const pendingRelease = useRef<number[]>([]);

  useEffect(() => {
    setThreadId(readStoredThread());
  }, []);

  const selectThread = useCallback((next: string | null) => {
    setThreadId(next);
    try {
      if (next) window.sessionStorage.setItem(THREAD_STORAGE_KEY, next);
      else window.sessionStorage.removeItem(THREAD_STORAGE_KEY);
    } catch {
      // Private browsing can block storage; the conversation still works for this page.
    }
  }, []);

  const registerAppShell = useCallback(() => {
    setShellCount((count) => count + 1);
    return () => {
      const timer = window.setTimeout(() => setShellCount((count) => Math.max(0, count - 1)), SHELL_GRACE_MS);
      pendingRelease.current.push(timer);
    };
  }, []);

  useEffect(() => () => pendingRelease.current.forEach((timer) => window.clearTimeout(timer)), []);

  const openDrawer = useCallback(() => {
    setQuickOpenState(false);
    setDrawerOpen(true);
  }, []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const toggleDrawer = useCallback(() => {
    setQuickOpenState(false);
    setDrawerOpen((open) => !open);
  }, []);
  const setQuickOpen = useCallback((open: boolean) => {
    if (open) setDrawerOpen(false);
    setQuickOpenState(open);
  }, []);
  const newConversation = useCallback(() => selectThread(null), [selectThread]);

  const inApp = shellCount > 0;

  // Ctrl/Cmd + J opens or closes the assistant drawer anywhere in the signed-in app.
  useEffect(() => {
    if (!inApp) return;
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "j") {
        event.preventDefault();
        toggleDrawer();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inApp, toggleDrawer]);

  const value = useMemo<AssistantState>(
    () => ({
      drawerOpen: drawerOpen && inApp,
      quickOpen: quickOpen && inApp,
      threadId,
      inApp,
      openDrawer,
      closeDrawer,
      toggleDrawer,
      setQuickOpen,
      selectThread,
      newConversation,
      registerAppShell,
    }),
    [drawerOpen, quickOpen, threadId, inApp, openDrawer, closeDrawer, toggleDrawer, setQuickOpen, selectThread, newConversation, registerAppShell],
  );

  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}

export function useAssistant() {
  const value = useContext(AssistantContext);
  if (!value) throw new Error("useAssistant must be used inside AssistantProvider.");
  return value;
}

/** AppShell calls this so the assistant knows a signed-in app page is on screen. */
export function useRegisterAppShell() {
  const { registerAppShell } = useAssistant();
  useEffect(() => registerAppShell(), [registerAppShell]);
}
