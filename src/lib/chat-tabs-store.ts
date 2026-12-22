import { create } from 'zustand';
import { persist, type StateStorage } from 'zustand/middleware';
import type { ChatMessage } from '@/types/chat-message.model';

export interface ChatTab {
  id: string;
  /** 'meeting' is a chat on the transcript backend: its messages live there, not in this tab. */
  type: 'chat' | 'browser' | 'meeting';
  title: string;
  messages: ChatMessage[];
  model: string;
  streamingText: string;
  streamingReasoning: string;
  isStreaming: boolean;
  error: string | null;
  createdAt: number;
  url?: string;
  /** Set on 'meeting' tabs. */
  meetingId?: string;
  chatId?: string;
}

interface ChatTabsState {
  tabs: ChatTab[];
  activeTabId: string | null;
  pinnedTabId: string | null;
  createTab: (model: string) => string;
  createBrowserTab: (url?: string) => string;
  /** Opens a backend chat as a tab; a chat that already has one is just brought forward. */
  createMeetingTab: (meetingId: string, chatId: string, title: string) => string;
  closeTab: (tabId: string) => void;
  setActiveTabId: (tabId: string) => void;
  setPinnedTabId: (tabId: string | null) => void;
  appendUserMessage: (tabId: string, content: string) => void;
  appendStreamChunk: (tabId: string, type: 'text' | 'reasoning', delta: string) => void;
  finalizeStream: (tabId: string) => void;
  setNonStreamResult: (tabId: string, text: string, reasoning?: string) => void;
  setError: (tabId: string, message: string | null) => void;
  setStreaming: (tabId: string, isStreaming: boolean) => void;
  updateTabTitle: (tabId: string, title: string) => void;
  setModel: (tabId: string, model: string) => void;
  /** Removes the user message at `index` together with the assistant reply that follows it. */
  deleteExchange: (tabId: string, index: number) => void;
}

const DEFAULT_TITLE = 'New chat';

function newTab(model: string): ChatTab {
  return {
    id: crypto.randomUUID(),
    type: 'chat',
    title: DEFAULT_TITLE,
    messages: [],
    model,
    streamingText: '',
    streamingReasoning: '',
    isStreaming: false,
    error: null,
    createdAt: Date.now(),
  };
}

function newBrowserTab(url: string): ChatTab {
  return {
    id: crypto.randomUUID(),
    type: 'browser',
    title: 'Browser',
    messages: [],
    model: '',
    streamingText: '',
    streamingReasoning: '',
    isStreaming: false,
    error: null,
    createdAt: Date.now(),
    url,
  };
}

function newMeetingTab(meetingId: string, chatId: string, title: string): ChatTab {
  return {
    id: crypto.randomUUID(),
    type: 'meeting',
    title,
    messages: [],
    model: '',
    streamingText: '',
    streamingReasoning: '',
    isStreaming: false,
    error: null,
    createdAt: Date.now(),
    meetingId,
    chatId,
  };
}

const TABS_KEY = 'ai.chatTabs';

/**
 * Whose tabs are on screen. Tabs are saved under `ai.chatTabs:<userId>`, so two accounts on
 * one device each get their own. With nobody signed in nothing is read or written.
 */
let scopeUserId: string | null = null;
const scopedKey = (): string | null => (scopeUserId ? `${TABS_KEY}:${scopeUserId}` : null);

let isAnyStreaming = false;
let pendingWrite: { key: string; value: string } | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

const DEBOUNCE_MS = 300;

const throttledStorage: StateStorage = {
  getItem: () => {
    const key = scopedKey();
    return key ? localStorage.getItem(key) : null;
  },
  removeItem: () => {
    const key = scopedKey();
    if (key) localStorage.removeItem(key);
  },
  setItem: (_name, value) => {
    // The key is fixed when the write is queued, so a later account switch cannot redirect it.
    const key = scopedKey();
    if (!key) return;
    pendingWrite = { key, value };
    if (isAnyStreaming) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(flushPendingWrite, DEBOUNCE_MS);
  },
};

function flushPendingWrite() {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (pendingWrite) {
    localStorage.setItem(pendingWrite.key, pendingWrite.value);
    pendingWrite = null;
  }
}

type PersistedChatTabsState = { tabs: ChatTab[]; activeTabId: string | null };

const EMPTY_TABS = { tabs: [] as ChatTab[], activeTabId: null, pinnedTabId: null };

export const useChatTabsStore = create<ChatTabsState>()(
  persist<ChatTabsState, [], [], PersistedChatTabsState>(
    (set, get) => ({
      tabs: [],
      activeTabId: null,
      pinnedTabId: null,

      createTab: (model) => {
        const tab = newTab(model);
        set((state) => ({ tabs: [...state.tabs, tab], activeTabId: tab.id }));
        return tab.id;
      },

      createBrowserTab: (url) => {
        const tab = newBrowserTab(url || 'https://www.google.com');
        set((state) => ({ tabs: [...state.tabs, tab], activeTabId: tab.id }));
        return tab.id;
      },

      createMeetingTab: (meetingId, chatId, title) => {
        const existing = get().tabs.find((t) => t.type === 'meeting' && t.chatId === chatId);
        if (existing) {
          set({ activeTabId: existing.id });
          return existing.id;
        }
        const tab = newMeetingTab(meetingId, chatId, title);
        // An untouched "New chat" is only a placeholder; it should not sit beside the chat being opened.
        const isPlaceholder = (t: ChatTab) =>
          t.type === 'chat' && t.messages.length === 0 && !t.isStreaming && !t.streamingText && !t.error;
        set((state) => {
          const kept = state.tabs.filter((t) => !isPlaceholder(t) || t.id === state.pinnedTabId);
          return {
            tabs: [...kept, tab],
            activeTabId: tab.id,
            pinnedTabId: kept.some((t) => t.id === state.pinnedTabId) ? state.pinnedTabId : null,
          };
        });
        return tab.id;
      },

      closeTab: (tabId) => {
        set((state) => {
          const tabs = state.tabs.filter((t) => t.id !== tabId);
          const activeTabId =
            state.activeTabId === tabId ? (tabs[tabs.length - 1]?.id ?? null) : state.activeTabId;
          const pinnedTabId = state.pinnedTabId === tabId ? null : state.pinnedTabId;
          return { tabs, activeTabId, pinnedTabId };
        });
      },

      setActiveTabId: (tabId) => set({ activeTabId: tabId }),

      setPinnedTabId: (tabId) => set({ pinnedTabId: tabId }),

      appendUserMessage: (tabId, content) => {
        set((state) => ({
          tabs: state.tabs.map((t) =>
            t.id === tabId
              ? { ...t, messages: [...t.messages, { role: 'user', content, sentAt: Date.now() }], error: null }
              : t
          ),
        }));
      },

      appendStreamChunk: (tabId, type, delta) => {
        set((state) => ({
          tabs: state.tabs.map((t) =>
            t.id === tabId
              ? type === 'text'
                ? { ...t, streamingText: t.streamingText + delta }
                : { ...t, streamingReasoning: t.streamingReasoning + delta }
              : t
          ),
        }));
      },

      finalizeStream: (tabId) => {
        set((state) => ({
          tabs: state.tabs.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  messages: t.streamingText
                    ? [...t.messages, { role: 'assistant' as const, content: t.streamingText, sentAt: Date.now() }]
                    : t.messages,
                  streamingText: '',
                  streamingReasoning: '',
                  isStreaming: false,
                }
              : t
          ),
        }));
        isAnyStreaming = get().tabs.some((t) => t.isStreaming);
        if (!isAnyStreaming) flushPendingWrite();
      },

      setNonStreamResult: (tabId, text, reasoning) => {
        set((state) => ({
          tabs: state.tabs.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  messages: [...t.messages, { role: 'assistant' as const, content: text, sentAt: Date.now() }],
                  streamingReasoning: reasoning ?? '',
                  isStreaming: false,
                }
              : t
          ),
        }));
        isAnyStreaming = get().tabs.some((t) => t.isStreaming);
        if (!isAnyStreaming) flushPendingWrite();
      },

      setError: (tabId, message) => {
        set((state) => ({
          tabs: state.tabs.map((t) => (t.id === tabId ? { ...t, error: message, isStreaming: false } : t)),
        }));
        isAnyStreaming = get().tabs.some((t) => t.isStreaming);
        if (!isAnyStreaming) flushPendingWrite();
      },

      setStreaming: (tabId, streaming) => {
        set((state) => ({
          tabs: state.tabs.map((t) => (t.id === tabId ? { ...t, isStreaming: streaming } : t)),
        }));
        isAnyStreaming = get().tabs.some((t) => t.isStreaming);
      },

      updateTabTitle: (tabId, title) => {
        set((state) => ({
          tabs: state.tabs.map((t) => (t.id === tabId ? { ...t, title } : t)),
        }));
      },

      deleteExchange: (tabId, index) => {
        set((state) => ({
          tabs: state.tabs.map((t) => {
            if (t.id !== tabId) return t;
            const reply = t.messages[index + 1];
            const count = reply?.role === 'assistant' ? 2 : 1;
            return { ...t, messages: t.messages.filter((_, i) => i < index || i >= index + count) };
          }),
        }));
      },

      setModel: (tabId, model) => {
        set((state) => ({
          tabs: state.tabs.map((t) => (t.id === tabId ? { ...t, model } : t)),
        }));
      },
    }),
    {
      name: TABS_KEY,
      // Nothing is read until an account is known (switchChatTabsUser).
      skipHydration: true,
      storage: {
        getItem: (name) => {
          const value = throttledStorage.getItem(name) as string | null;
          return value ? JSON.parse(value) : null;
        },
        setItem: (name, value) => throttledStorage.setItem(name, JSON.stringify(value)),
        removeItem: (name) => throttledStorage.removeItem(name),
      },
      partialize: (state) => ({
        tabs: state.tabs.map((t) => ({ ...t, streamingText: '', streamingReasoning: '', isStreaming: false })),
        activeTabId: state.activeTabId,
      }),
    }
  )
);

export const DEFAULT_TAB_TITLE = DEFAULT_TITLE;

/**
 * Before accounts existed, tabs were saved under one shared key. The first account to sign in
 * on this device takes them over, and the shared copy is removed so no later account sees it.
 */
function claimLegacyTabs(userId: string): void {
  const legacy = localStorage.getItem(TABS_KEY);
  if (legacy === null) return;
  const key = `${TABS_KEY}:${userId}`;
  if (localStorage.getItem(key) === null) localStorage.setItem(key, legacy);
  localStorage.removeItem(TABS_KEY);
}

/**
 * Shows this account's saved tabs (or none when signed out). The previous account's tabs are
 * saved first, then cleared from memory, so they can neither be lost nor leak.
 */
export function switchChatTabsUser(userId: string | null): void {
  flushPendingWrite();
  // Clear with no account selected, so the empty state is not saved over anyone's tabs.
  scopeUserId = null;
  isAnyStreaming = false;
  useChatTabsStore.setState({ ...EMPTY_TABS });
  if (userId === null) return;
  try {
    claimLegacyTabs(userId);
  } catch {
    // storage unavailable: start with no saved tabs
  }
  scopeUserId = userId;
  void useChatTabsStore.persist.rehydrate();
}
