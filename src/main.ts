import 'dotenv/config';
import { app, BrowserWindow, clipboard, globalShortcut, safeStorage, session } from 'electron';
import path from 'node:path';
import dns from 'node:dns';

// Node's resolver tries IPv6 first by default and can hard-fail
// (ENOTFOUND) on networks where IPv6 is broken, even though Chromium's
// own resolver (used by the renderer) works fine. Main-process fetch calls
// (e.g. minting the realtime token) go through Node's resolver, so this
// must be set here.
dns.setDefaultResultOrder('ipv4first');
import started from 'electron-squirrel-startup';
import { updateElectronApp } from 'update-electron-app';
import { registerIpcMain } from '@egoist/tipc/main';
import { AiChatService } from './ai/services/ai-chat.service';
import { createAiChatRouter } from './ai/controllers/ai-chat.router';
import { OpenaiChatAdapterFactory } from './ai/adapters/openai.adapter';
import { AiRealtimeService } from './ai/services/ai-realtime.service';
import { createAiRealtimeRouter } from './ai/controllers/ai-realtime.router';
import { OpenaiRealtimeTokenAdapterFactory } from './ai/adapters/openai-realtime-token.adapter';
import { createWindowRouter } from './window/window.router';
import { getRendererHandlers } from '@egoist/tipc/main';
import type { WindowRendererHandlers } from './window/window.handlers';
import { createUpdateRouter } from './window/window.update.router';
import { BackendApi } from './transcript/services/backend-api.client';
import { MeetingService } from './transcript/services/meeting.service';
import { createTranscriptRouter } from './transcript/controllers/transcript.router';
import { createMeetingChatRouter } from './transcript/controllers/meeting-chat.router';
import type { TranscriptRendererHandlers } from './transcript/controllers/transcript.handlers';
import { APP_PROTOCOL, findJoinUrl } from './transcript/deep-link';
import { DeepLinkInbox } from './transcript/services/deep-link-inbox';
import { MeetingChatService } from './transcript/services/meeting-chat.service';
import { DEFAULT_BACKEND_URL } from './transcript/backend-url';
import { AuthService } from './auth/auth.service';
import { createAuthRouter } from './auth/auth.router';
import { SafeStorageTokenStore } from './auth/token-store';
import { createUpdateWindow, createPillWindow, positionPillTopCenter, PILL_WIDTH } from './window/window.settings';

app.setName('System Container');

// A meeting link opens this app, so only one copy may run: a second launch (which is how
// Windows and Linux deliver a clicked link) hands its link to the first and exits.
const deepLinks = new DeepLinkInbox();
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

if (process.defaultApp && process.argv[1]) {
  // Running from source, the operating system must be told to start electron with the app path.
  app.setAsDefaultProtocolClient(APP_PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient(APP_PROTOCOL);
}
const coldStartLink = findJoinUrl(process.argv);
if (coldStartLink) deepLinks.receive(coldStartLink);

// Handle Squirrel events on Windows (install/update/uninstall)
if (started) {
  app.quit();
}

// Testing two copies side by side (each with its own --user-data-dir): global shortcuts belong to
// whichever copy grabbed them first, and the hidden window has no taskbar entry to reach the
// second copy. With MULTI_INSTANCE=1 the shortcuts only act on the focused window (except Ctrl+\ while
// the window is hidden, which is held globally so the window can be brought back).
const MULTI_INSTANCE = process.env.MULTI_INSTANCE === '1';
const localShortcuts: { key: string; shift: boolean; run: () => void }[] = [];
const bindShortcut = (accelerator: string, run: () => void): boolean => {
  if (!MULTI_INSTANCE) return globalShortcut.register(accelerator, run);
  const parts = accelerator.split('+');
  localShortcuts.push({ key: parts[parts.length - 1].toLowerCase(), shift: parts.includes('Shift'), run });
  return true;
};

let mainWindow: BrowserWindow | null = null;
let updateWindow: BrowserWindow | null = null;
let upgradeWindow: BrowserWindow | null = null;
let pillWindow: BrowserWindow | null = null;

const createWindow = () => {
  mainWindow = new BrowserWindow({
    title: 'System Container',
    frame: false,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }
};

const aiChatService = new AiChatService(new OpenaiChatAdapterFactory());
const aiRealtimeService = new AiRealtimeService(new OpenaiRealtimeTokenAdapterFactory());
// The renderer overrides the URL from its saved setting at startup (transcriptConfigure).
const meetingService = new MeetingService(new BackendApi(process.env.BACKEND_URL?.trim() || DEFAULT_BACKEND_URL));
// Shares the meeting service's API client, so a changed backend URL applies to chats too.
const meetingChatService = new MeetingChatService(meetingService.api);
// The session token lives here, in the main process, and never reaches the renderer.
const authService = new AuthService(
  meetingService.api,
  new SafeStorageTokenStore(() => path.join(app.getPath('userData'), 'session.bin'), safeStorage),
  // Signing out ends a meeting this app started; once the token is gone it could not.
  { beforeSignOut: () => meetingService.endOwnedMeeting() },
);
// Whatever ended the session (sign-out or an expired token), nothing keeps streaming as the old account.
authService.onChange((state) => {
  if (state.status !== 'signedOut') return;
  meetingService.unsubscribe();
  meetingChatService.unfollowAll();
});

// Single source of truth for click-through state, shared between the
// settings toggle (renderer -> tipc) and the Ctrl+Shift+X shortcut, so
// neither can drift out of sync with the other.
let clickThroughEnabled = false;
const applyClickThrough = (enabled: boolean) => {
  if (!mainWindow) return;
  clickThroughEnabled = enabled;
  mainWindow.setIgnoreMouseEvents(enabled, { forward: true });
  mainWindow.setAlwaysOnTop(enabled, 'screen-saver', 1);
  if (enabled) mainWindow.moveTop();
};

// Single source of truth for opacity, shared between the settings slider
// (renderer -> tipc) and the Ctrl+I/Ctrl+D shortcuts.
const OPACITY_STEP = 0.05;
const OPACITY_MIN = 0.2;
const OPACITY_MAX = 1;
let windowOpacity = 1;
const applyOpacity = (opacity: number) => {
  if (!mainWindow) return;
  windowOpacity = Math.min(OPACITY_MAX, Math.max(OPACITY_MIN, opacity));
  mainWindow.setOpacity(windowOpacity);
};

// Tracks whether the main window was actually visible right before the pill
// hid it, so hiding the pill only restores it when that was the case (e.g.
// not when the user had already stealth-hidden it via Ctrl+\).
let mainWasVisibleBeforePill = false;

const showPill = () => {
  if (mainWindow?.isVisible()) {
    mainWasVisibleBeforePill = true;
    mainWindow.hide();
  }
  if (!pillWindow || pillWindow.isDestroyed()) {
    pillWindow = createPillWindow();
  }
  positionPillTopCenter(pillWindow);
  pillWindow.show();
};

const hidePill = () => {
  pillWindow?.hide();
  if (mainWasVisibleBeforePill) {
    mainWasVisibleBeforePill = false;
    mainWindow?.show();
  }
};

const togglePill = () => {
  if (pillWindow && !pillWindow.isDestroyed() && pillWindow.isVisible()) {
    hidePill();
  } else {
    showPill();
  }
};

const resizePill = (height: number) => {
  if (!pillWindow || pillWindow.isDestroyed()) return;
  pillWindow.setSize(PILL_WIDTH, Math.round(height));
};

const router = {
  ai: {
    ...createAiChatRouter(aiChatService),
    ...createAiRealtimeRouter(aiRealtimeService),
  },
  window: createWindowRouter(applyClickThrough, applyOpacity, resizePill, hidePill, (text) => clipboard.writeText(text)),
  update: createUpdateRouter(() => updateWindow),
  transcript: createTranscriptRouter(meetingService, deepLinks),
  meetingChat: createMeetingChatRouter(meetingChatService),
  auth: createAuthRouter(authService),
  // upgrade: createUpgradeRouter(() => upgradeWindow),
};
registerIpcMain(router);

export type AppRouter = typeof router;

updateElectronApp({
  notifyUser: false,
  onNotifyUser: ({ releaseNotes }) => {
    updateWindow = createUpdateWindow(releaseNotes ?? '');
  },
});

app.whenReady().then(async () => {
  // A second copy was started only to hand its link over; the first one carries on.
  if (!gotLock) return;

  // Realtime voice chat needs the mic (getUserMedia) — Electron denies media
  // permission requests by default unless explicitly allowed here.
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'media');
  });

  createWindow();

  if (MULTI_INSTANCE) {
    mainWindow?.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || !(input.control || input.meta)) return;
      const hit = localShortcuts.find((s) => s.key === input.key.toLowerCase() && s.shift === input.shift);
      if (!hit) return;
      event.preventDefault();
      hit.run();
    });
  }

  // <webview> guest pages run in their own webContents/process, so keydown
  // inside them never reaches the host renderer's window listener. Catch the
  // find-in-page shortcut here and forward it to the host window, tagged with
  // the guest's webContents id so only the matching pane's find bar opens.
  app.on('web-contents-created', (_event, contents) => {
    console.log('[find-debug] web-contents-created type=', contents.getType());
    if (contents.getType() !== 'webview') return;
    contents.on('before-input-event', (_inputEvent, input) => {
      console.log('[find-debug] before-input-event', input.type, input.key, input.control, input.meta);
      if (input.type !== 'keyDown') return;
      if (!(input.control || input.meta) || input.key.toLowerCase() !== 'f') return;
      if (!mainWindow) return;
      getRendererHandlers<WindowRendererHandlers>(mainWindow.webContents).onBrowserFindShortcut.send({
        webContentsId: contents.id,
      });
    });
  });

  // Click-through can make the whole window unclickable, so this shortcut is
  // the only way back in — it flips click-through on/off and tells the
  // renderer to sync its toggle to match.
  const toggleClickThrough = () => {
    if (!mainWindow) return;
    applyClickThrough(!clickThroughEnabled);
    getRendererHandlers<WindowRendererHandlers>(mainWindow.webContents).onClickThroughChanged.send({
      enabled: clickThroughEnabled,
    });
  };

  if (!bindShortcut('CommandOrControl+Shift+X', toggleClickThrough)) {
    console.error('Failed to register CommandOrControl+Shift+X shortcut.');
  }

  const nudgeOpacity = (delta: number) => {
    if (!mainWindow) return;
    applyOpacity(windowOpacity + delta);
    getRendererHandlers<WindowRendererHandlers>(mainWindow.webContents).onOpacityChanged.send({
      opacity: windowOpacity,
    });
  };

  if (!bindShortcut('CommandOrControl+I', () => nudgeOpacity(OPACITY_STEP))) {
    console.error('Failed to register CommandOrControl+I shortcut.');
  }

  if (!bindShortcut('CommandOrControl+D', () => nudgeOpacity(-OPACITY_STEP))) {
    console.error('Failed to register CommandOrControl+D shortcut.');
  }

  // Floating pill toolbar — not shown at launch, only summoned on demand.
  if (!bindShortcut('CommandOrControl+T', togglePill)) {
    console.error('Failed to register CommandOrControl+T shortcut.');
  }

  // Stealth toggle: hide/show main window without closing the process.
  const REVEAL_ACCELERATOR = 'CommandOrControl+\\';
  const toggleMainWindow = () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) {
      mainWindow.hide();
      // With MULTI_INSTANCE the shortcut is only seen by a focused window, and a hidden
      // window never has focus, so it could not be brought back. Hold the shortcut globally
      // for as long as the window is hidden.
      if (MULTI_INSTANCE && !globalShortcut.isRegistered(REVEAL_ACCELERATOR)) {
        globalShortcut.register(REVEAL_ACCELERATOR, toggleMainWindow);
      }
    } else {
      if (MULTI_INSTANCE) globalShortcut.unregister(REVEAL_ACCELERATOR);
      mainWindow.show();
      mainWindow.focus();
    }
  };

  if (!bindShortcut(REVEAL_ACCELERATOR, toggleMainWindow)) {
    console.error('Failed to register CommandOrControl+\\ shortcut.');
  }

  // Frameless window has no native close button — this is the only way to quit.
  if (!bindShortcut('CommandOrControl+Q', () => app.quit())) {
    console.error('Failed to register CommandOrControl+Q shortcut.');
  }
});

// A link clicked while the app is running: Windows and Linux start a second copy with the link in
// its arguments, macOS raises open-url. Either way the window comes forward and is told, and the
// invite also waits in the inbox in case the window is still loading and misses the push.
const revealForInvite = () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
};
deepLinks.onToken((token) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  revealForInvite();
  getRendererHandlers<TranscriptRendererHandlers>(mainWindow.webContents).onInviteLink.send({ token });
});
app.on('second-instance', (_event, argv) => {
  const link = findJoinUrl(argv);
  if (link) deepLinks.receive(link);
  else revealForInvite();
});
app.on('open-url', (event, url) => {
  event.preventDefault();
  deepLinks.receive(url);
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

// Quitting ends a meeting this app started. Minimizing or hiding a window (stealth toggle,
// pill) never reaches here: only a real quit does. The server drains queued segments before
// answering, so quit is held until that is done (or times out).
let quitAfterMeetingEnd = false;
app.on('before-quit', (event) => {
  if (quitAfterMeetingEnd || !meetingService.hasOwnedLiveMeeting) return;
  event.preventDefault();
  quitAfterMeetingEnd = true;
  void meetingService.endOwnedMeeting().finally(() => app.quit());
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
