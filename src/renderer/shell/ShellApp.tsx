import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import type {
  AppStateSnapshot,
  ChatMessageRecord,
  CursorSpeed,
  FrameStats,
  OverlaySnapshot,
  PublicConfig,
  SessionRecord,
  ShellEvent,
} from '../../shared/types';
import { ChuteIcon, GearIcon } from '../shared/icons';
import { applyTheme } from '../shared/theme';
import { shellApi } from './api';
import { SettingsDialog } from './SettingsDialog';

interface Toast {
  id: number;
  text: string;
}

interface Ui {
  config: PublicConfig | null;
  sessions: SessionRecord[];
  currentSessionId: string | null;
  state: AppStateSnapshot;
  usage: { percent: number; costUsd: number; budgetUsd: number } | null;
  shortcut: string | null;
  stopShortcut: string | null;
  overlay: OverlaySnapshot | null;
  vision: FrameStats | null;
  toast: Toast | null;
}

const INITIAL_UI: Ui = {
  config: null,
  sessions: [],
  currentSessionId: null,
  state: { active: false, paused: false, status: { state: 'idle', text: 'Ready' }, sessionId: null },
  usage: null,
  shortcut: null,
  stopShortcut: null,
  overlay: null,
  vision: null,
  toast: null,
};

const SPEED_LABEL: Record<string, string> = { default: 'Default', fastest: 'Fastest' };
const CURSOR_LABEL: Record<CursorSpeed, string> = { slow: 'Slow', default: 'Default', fastest: 'Fastest' };

const SUGGESTIONS = [
  { icon: '◎', text: 'Show me where to change the theme, then change it' },
  { icon: '✦', text: 'Draw a step-by-step guide to undo an email in Gmail' },
  { icon: '✎', text: 'Turn the overlay text red and the background darker' },
  { icon: '⌘', text: 'Open my browser and search for OpenAI Skydive' },
];

function shortcutLabel(accel: string | null | undefined): string {
  return String(accel || 'Control+Space')
    .replace(/CommandOrControl/g, 'Ctrl')
    .replace(/Control/g, 'Ctrl')
    .replace(/Command/g, 'Cmd')
    .replace(/\+/g, '+');
}

function reduce(ui: Ui, ev: ShellEvent): Ui {
  switch (ev.type) {
    case 'sessions':
      return { ...ui, sessions: ev.sessions || [], currentSessionId: ev.currentSessionId };
    case 'message': {
      const sessions = ui.sessions.map((s) =>
        s.id === ev.sessionId ? { ...s, messages: [...(s.messages || []), ev.message], updatedAt: Date.now() } : s
      );
      return { ...ui, sessions };
    }
    case 'state':
      return { ...ui, state: ev.state };
    case 'status':
      return {
        ...ui,
        state: { ...ui.state, status: ev.status, paused: ev.status.state === 'paused' && ui.state.active },
      };
    case 'usage':
      return { ...ui, usage: ev.usage };
    case 'config':
      return { ...ui, config: ev.config };
    case 'shortcut':
      return { ...ui, shortcut: ev.shortcut, stopShortcut: ev.stopShortcut };
    case 'vision':
      return { ...ui, vision: ev.stats };
    case 'error':
      return { ...ui, toast: { id: Date.now(), text: ev.text } };
    default:
      return ui;
  }
}

/* ------------------------------------------------------------------ */
/* Message rendering                                                   */
/* ------------------------------------------------------------------ */

function MessageView({ message }: { message: ChatMessageRecord }): JSX.Element {
  const kind = message.kind || message.role;
  if (kind === 'goal' || kind === 'followup' || message.role === 'user') {
    return (
      <div className="msg user">
        <div className="who">You</div>
        <div className="bubble">{message.text}</div>
      </div>
    );
  }
  if (kind === 'done') {
    return (
      <div className="msg assistant done">
        <div className="who">
          <ChuteIcon size={20} />
        </div>
        <div className="bubble">
          <span>✓</span>
          <span>{message.text}</span>
        </div>
      </div>
    );
  }
  if (kind === 'log' || kind === 'error' || kind === 'system') {
    return <div className={`msg ${kind}`}>{message.text}</div>;
  }
  return (
    <div className="msg assistant">
      <div className="who">
        <ChuteIcon size={20} />
      </div>
      <div className="bubble">{message.text}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */

export function ShellApp(): JSX.Element {
  const [ui, setUi] = useState<Ui>(INITIAL_UI);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => applyTheme(ui.config?.theme), [ui.config?.theme]);

  useEffect(() => {
    let alive = true;
    const off = shellApi.onEvent((ev) => setUi((prev) => reduce(prev, ev)));
    shellApi
      .snapshot()
      .then((snap) => {
        if (!alive) return;
        setUi((prev) => ({
          ...prev,
          config: snap.config,
          sessions: snap.sessions || [],
          currentSessionId: snap.currentSessionId,
          state: snap.state,
          usage: snap.usage,
          shortcut: snap.shortcut,
          stopShortcut: snap.stopShortcut,
          overlay: snap.overlay,
        }));
      })
      .catch((err: unknown) => {
        if (!alive) return;
        const text = err instanceof Error ? err.message : String(err);
        setUi((prev) => ({ ...prev, toast: { id: Date.now(), text: 'Could not load state: ' + text } }));
      });
    return () => {
      alive = false;
      off();
    };
  }, []);

  // Toast auto-hide.
  useEffect(() => {
    if (!ui.toast) return;
    const id = ui.toast.id;
    const timer = setTimeout(() => {
      setUi((prev) => (prev.toast && prev.toast.id === id ? { ...prev, toast: null } : prev));
    }, 4500);
    return () => clearTimeout(timer);
  }, [ui.toast]);

  // Double Escape inside the main window also stops the task.
  useEffect(() => {
    let last = 0;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || !ui.state.active) return;
      const now = Date.now();
      if (now - last <= 500) {
        last = 0;
        shellApi.stop();
      } else {
        last = now;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ui.state.active]);

  const current = ui.sessions.find((s) => s.id === ui.currentSessionId) || null;
  const messages = current && current.messages ? current.messages : [];

  useEffect(() => {
    const chat = chatRef.current;
    if (chat) chat.scrollTop = chat.scrollHeight;
  }, [messages.length, ui.currentSessionId, ui.state.active, ui.state.status.text]);

  const submitComposer = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;
    if (ui.state.active) shellApi.instruction(text);
    else shellApi.start(text);
    input.value = '';
    input.style.height = 'auto';
  }, [ui.state.active]);

  const autoGrow = (): void => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = Math.min(140, input.scrollHeight) + 'px';
  };

  const startSuggestion = (text: string): void => {
    shellApi.start(text);
  };

  const config = ui.config;
  const status = ui.state.status || { state: 'idle', text: 'Ready' };
  const active = ui.state.active;
  const paused = ui.state.paused;
  const vision = ui.vision;

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <ChuteIcon size={30} />
          </div>
          <div>
            <div className="brand-name">Open Skydive</div>
            <div className="brand-sub">open computer use</div>
          </div>
        </div>

        <button id="newTaskBtn" className="new-task" type="button" onClick={() => shellApi.newSession()}>
          <span className="plus">+</span> New task
        </button>

        <div className="section-label">Sessions</div>
        <div id="sessionList" className="session-list">
          {!ui.sessions.length && (
            <div className="session-empty">No tasks yet. Start one from the box below or from the floating panel.</div>
          )}
          {ui.sessions.map((s) => (
            <div
              key={s.id}
              className={'session-item' + (s.id === ui.currentSessionId ? ' selected' : '')}
              onClick={() => setUi((prev) => ({ ...prev, currentSessionId: s.id }))}
            >
              <span className="session-title">{s.title || 'Untitled task'}</span>
              <button
                className="session-del"
                type="button"
                title="Delete"
                onClick={(e) => {
                  e.stopPropagation();
                  shellApi.deleteSession(s.id);
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>

        <div className="sidebar-footer">
          <div className="profile">
            <div className="avatar">Y</div>
            <div className="profile-name">You</div>
          </div>
          <div className="footer-actions">
            <button
              id="themeBtn"
              className="icon-btn"
              type="button"
              data-tip={config?.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              aria-label="Toggle theme"
              onClick={() => {
                const next = config?.theme === 'dark' ? 'light' : 'dark';
                void shellApi.saveConfig({ theme: next });
              }}
            >
              {config?.theme === 'dark' ? '☀' : '☾'}
            </button>
            <button
              id="openPanelBtn"
              className="icon-btn skydive-btn"
              type="button"
              data-tip="Open Skydive panel"
              aria-label="Open Skydive panel"
              onClick={() => shellApi.openPanel()}
            >
              <ChuteIcon size={28} />
            </button>
            <button
              id="settingsBtn"
              className="icon-btn"
              type="button"
              data-tip="Settings"
              aria-label="Settings"
              onClick={() => setSettingsOpen(true)}
            >
              <GearIcon size={20} />
            </button>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="topbar-title">{current ? current.title : 'New task'}</div>
          <div className="topbar-right">
            <span className="chip" id="modelChip">
              Model: {SPEED_LABEL[config?.modelSpeed || 'default']}
            </span>
            <span className="chip" id="cursorChip">
              Cursor: {CURSOR_LABEL[config?.cursorSpeed || 'default']}
            </span>
            {config && (
              <span className="chip" id="visionChip" title="Live screen vision loop">
                Vision: {config.vision.fps} fps · {Math.round(config.vision.scale * 100)}%
              </span>
            )}
            <span className={'status-pill' + (active ? (paused ? ' paused' : ' working') : '')} id="statusPill">
              <i />
              <span>{status.text || 'Ready'}</span>
            </span>
          </div>
        </header>

        <section className="chat" id="chat" ref={chatRef}>
          {!messages.length ? (
            <div className="welcome">
              <div className="welcome-logo">
                <ChuteIcon size={76} />
              </div>
              <h1>Use your computer at the speed of thought.</h1>
              <p>
                Tell Open Skydive what to do, by typing or speaking. It sees your screen in a live loop, moves the mouse,
                types, clicks, and draws guides on top of your apps. Guide it, pause it, or stop it at any time.
              </p>
              <div className="hero-badges">
                <span>◉ Live screen vision</span>
                <span>◈ Voice + text</span>
                <span>✦ On-screen guides</span>
              </div>
              <div className="suggestions">
                {SUGGESTIONS.map((s) => (
                  <button key={s.text} className="suggestion" type="button" onClick={() => startSuggestion(s.text)}>
                    <span className="ico">{s.icon}</span>
                    <span>{s.text}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="chat-inner">
              {messages.map((m, i) => (
                <MessageView key={`${m.time}-${i}`} message={m} />
              ))}
              {active && (
                <div className="msg log">
                  <span className="dot" />
                  <span>{status.text || 'Working…'}</span>
                </div>
              )}
            </div>
          )}
        </section>

        <footer className="composer-wrap">
          <div className={'live-bar' + (active ? '' : ' hidden') + (paused ? ' paused' : '')} id="liveBar">
            <div className="live-left">
              <span className="pulse" />
              <span className="live-text">{status.text || 'Skydive is working'}</span>
              {vision && active && (
                <span className="live-stats" title="Live screen stream">
                  {vision.fps.toFixed(1)} fps · {vision.delivered} frames sent · change {(vision.lastDiff * 100).toFixed(1)}%
                </span>
              )}
            </div>
            <div className="live-right">
              {active && paused && (
                <button className="btn ghost" type="button" onClick={() => shellApi.resume()}>
                  Resume
                </button>
              )}
              {active && (
                <button className="btn danger" type="button" onClick={() => shellApi.stop()}>
                  Stop
                </button>
              )}
            </div>
          </div>
          <div className="composer">
            <textarea
              id="composerInput"
              ref={inputRef}
              rows={1}
              placeholder={active ? 'Steer Open Skydive or answer its question…' : 'Tell Open Skydive what to do…'}
              onInput={autoGrow}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submitComposer();
                }
              }}
            />
            <button className="send-btn" type="button" onClick={submitComposer}>
              {active ? 'Send' : 'Start'}
            </button>
          </div>
          <div className="composer-hint">
            The floating panel opens with <b>{shortcutLabel(ui.shortcut || config?.shortcut)}</b>. Move your mouse to pause.
            Press <b>Esc Esc</b> to stop at once. Stop shortcut: <b>{shortcutLabel(ui.stopShortcut || config?.stopShortcut)}</b>.
          </div>
        </footer>
      </main>

      {settingsOpen && config && (
        <SettingsDialog
          config={config}
          onClose={() => setSettingsOpen(false)}
          onSaved={(cfg) => setUi((prev) => ({ ...prev, config: cfg }))}
        />
      )}

      {ui.toast && <div className="toast">{ui.toast.text}</div>}
    </div>
  );
}
