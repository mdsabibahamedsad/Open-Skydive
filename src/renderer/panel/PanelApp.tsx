import { useCallback, useEffect, useRef, useState, type CSSProperties, type JSX } from 'react';
import { DEFAULT_OVERLAY } from '../../shared/defaults';
import type {
  AgentStatus,
  CursorSpeed,
  FrameStats,
  ModelSpeed,
  OverlayStyle,
  PanelEvent,
  PublicConfig,
  ReviewRequest,
  ThemeMode,
  UsageSnapshot,
} from '../../shared/types';
import { ChuteIcon, ChevronIcon, MicIcon } from '../shared/icons';
import { applyTheme } from '../shared/theme';
import { panelApi } from './api';
import { VoiceController } from './voice';

type Mode = 'type' | 'voice';

interface ToastState {
  id: number;
  text: string;
  ttl: number;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}

export function PanelApp(): JSX.Element {
  const [active, setActive] = useState(false);
  const [paused, setPaused] = useState(false);
  const [status, setStatus] = useState<AgentStatus>({ state: 'idle', text: 'Ready' });
  const [usage, setUsage] = useState<UsageSnapshot | null>(null);
  const [vision, setVision] = useState<FrameStats | null>(null);
  const [review, setReview] = useState<ReviewRequest | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [overlay, setOverlay] = useState<OverlayStyle>(DEFAULT_OVERLAY);
  const [panelOpacity, setPanelOpacity] = useState(0.96);
  const [modelSpeed, setModelSpeed] = useState<ModelSpeed>('default');
  const [cursorSpeed, setCursorSpeed] = useState<CursorSpeed>('default');
  const [speakReplies, setSpeakReplies] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>('light');

  const [mode, setModeState] = useState<Mode>('type');
  const [listening, setListening] = useState(false);
  const [say, setSay] = useState('');
  const [text, setText] = useState('');
  const [toast, setToast] = useState<ToastState | null>(null);

  const expandedRef = useRef(false);
  const modeRef = useRef<Mode>('type');
  const speakRef = useRef(false);
  const reviewRef = useRef<ReviewRequest | null>(null);
  const voiceRef = useRef<VoiceController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastEscRef = useRef(0);

  useEffect(() => applyTheme(theme), [theme]);

  useEffect(() => {
    speakRef.current = speakReplies;
  }, [speakReplies]);

  const showToast = useCallback((message: string, ttl = 4500) => {
    setToast({ id: Date.now() + Math.random(), text: message, ttl });
  }, []);

  // Toast auto-hide.
  useEffect(() => {
    if (!toast) return;
    const id = toast.id;
    const timer = setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev));
    }, toast.ttl);
    return () => clearTimeout(timer);
  }, [toast]);

  // Voice controller lives for the whole panel window.
  useEffect(() => {
    const voice = new VoiceController({
      onListening: (on) => setListening(on),
      onSay: (message) => setSay(message),
      onToast: (message, ttl) => showToast(message, ttl),
    });
    voiceRef.current = voice;
    return () => {
      voice.stop();
      voiceRef.current = null;
    };
  }, [showToast]);

  const focusInputSoon = useCallback(() => {
    setTimeout(() => inputRef.current?.focus(), 30);
  }, []);

  const stopVoice = useCallback(() => {
    voiceRef.current?.stop();
  }, []);

  const changeMode = useCallback(
    (next: Mode) => {
      if (modeRef.current === next) return;
      modeRef.current = next;
      setModeState(next);
      if (next === 'voice') {
        if (!expandedRef.current) {
          expandedRef.current = true;
          setExpanded(true);
          panelApi.setExpanded(true);
        }
        void voiceRef.current?.start();
      } else {
        voiceRef.current?.stop();
      }
    },
    []
  );

  // Initial snapshot and event stream.
  useEffect(() => {
    let alive = true;
    const applyConfig = (cfg: PublicConfig): void => {
      setOverlay(cfg.overlay);
      setPanelOpacity(cfg.panelOpacity);
      setModelSpeed(cfg.modelSpeed);
      setCursorSpeed(cfg.cursorSpeed);
      setSpeakReplies(cfg.speakReplies);
      setTheme(cfg.theme);
    };
    const applyState = (state: { active: boolean; paused: boolean; status: AgentStatus }): void => {
      setActive(!!state.active);
      setPaused(!!state.paused);
      if (state.status) setStatus(state.status);
      if (!state.active) setSay('');
    };

    const off = panelApi.onEvent((ev: PanelEvent) => {
      switch (ev.type) {
        case 'state':
          applyState(ev.state);
          break;
        case 'status':
          setStatus(ev.status);
          setActive(!!ev.state.active);
          setPaused(!!ev.state.paused);
          break;
        case 'say': {
          setSay(ev.text);
          if (modeRef.current === 'voice' && speakRef.current && window.speechSynthesis) {
            try {
              window.speechSynthesis.cancel();
              window.speechSynthesis.speak(new SpeechSynthesisUtterance(ev.text));
            } catch {
              // Speech output is optional.
            }
          }
          break;
        }
        case 'review':
          reviewRef.current = ev.review;
          setReview(ev.review);
          break;
        case 'usage':
          setUsage(ev.usage);
          break;
        case 'style':
          setOverlay((prev) => ({ ...prev, ...ev.style }));
          break;
        case 'config':
          setOverlay(ev.config.overlay);
          setSpeakReplies(ev.config.speakReplies);
          setModelSpeed(ev.config.modelSpeed);
          setCursorSpeed(ev.config.cursorSpeed);
          if (typeof ev.config.panelOpacity === 'number') setPanelOpacity(ev.config.panelOpacity);
          if (ev.config.theme) setTheme(ev.config.theme);
          break;
        case 'toast':
          showToast(ev.text, ev.ttl ?? 4500);
          break;
        case 'expanded':
          expandedRef.current = !!ev.expanded;
          setExpanded(!!ev.expanded);
          if (!ev.expanded && modeRef.current === 'voice') voiceRef.current?.stop();
          break;
        case 'vision':
          setVision(ev.stats);
          break;
        case 'shown':
          break;
        default:
          break;
      }
    });

    panelApi
      .snapshot()
      .then((snap) => {
        if (!alive) return;
        applyConfig(snap.config);
        applyState(snap.state);
        setUsage(snap.usage);
        reviewRef.current = snap.overlay?.review ?? null;
        setReview(snap.overlay?.review ?? null);
        if (snap.overlay?.style) setOverlay(snap.overlay.style);
      })
      .catch(() => {
        // The panel still works with defaults.
      });

    return () => {
      alive = false;
      off();
    };
  }, [showToast]);

  // Keyboard shortcuts: Ctrl/Cmd+D toggles voice, Esc Esc stops, Enter approves a review.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        changeMode(modeRef.current === 'voice' ? 'type' : 'voice');
        return;
      }
      if (e.key === 'Escape') {
        const now = Date.now();
        if (now - lastEscRef.current <= 500) {
          lastEscRef.current = 0;
          voiceRef.current?.stop();
          panelApi.stop();
        } else {
          lastEscRef.current = now;
        }
        return;
      }
      if (e.key === 'Enter' && reviewRef.current && !isTypingTarget(e.target) && !isTypingTarget(document.activeElement)) {
        e.preventDefault();
        panelApi.approve();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [changeMode]);

  const toggleExpanded = useCallback(() => {
    const next = !expandedRef.current;
    expandedRef.current = next;
    setExpanded(next);
    panelApi.setExpanded(next);
    if (next && modeRef.current === 'type') focusInputSoon();
    if (!next && modeRef.current === 'voice') voiceRef.current?.stop();
  }, [focusInputSoon]);

  const submit = useCallback(() => {
    const clean = text.trim();
    if (!clean) {
      if (reviewRef.current) panelApi.approve();
      return;
    }
    panelApi.submit(clean);
    setText('');
    setSay('You: ' + clean);
  }, [text]);

  const onMic = (): void => {
    if (modeRef.current !== 'voice') {
      changeMode('voice');
    } else if (voiceRef.current?.isListening) {
      stopVoice();
    } else {
      void voiceRef.current?.start();
    }
  };

  const minimize = (): void => {
    stopVoice();
    panelApi.minimize();
  };

  const cycleCursorSpeed = (): void => {
    const order: CursorSpeed[] = ['slow', 'default', 'fastest'];
    const next = order[(order.indexOf(cursorSpeed) + 1) % order.length];
    panelApi.setCursorSpeed(next);
    setCursorSpeed(next);
  };
  const cursorLabel = cursorSpeed === 'fastest' ? 'Fastest' : cursorSpeed === 'slow' ? 'Slow' : 'Default';
  const pct = Math.max(0, Math.min(100, Number(usage?.percent) || 0));
  const usageLabel = usage && usage.percent > 0 && pct < 1 ? '<1%' : Math.round(pct) + '%';
  const placeholder =
    mode === 'voice'
      ? listening
        ? 'Listening… speak, or click the waveform bars to stop'
        : 'Voice is on. Click the microphone to listen.'
      : 'Ask Open Skydive to do something…';

  const rootStyle = {
    '--accent': overlay.accentColor,
    '--panel-opacity': String(panelOpacity),
  } as CSSProperties;

  const voiceOn = mode === 'voice' && listening;

  return (
    <div className="card-wrap" style={rootStyle}>
      <div className={'card' + (expanded ? ' expanded' : '')}>
        <header className="head">
          <div className="head-left">
            <div className="mark" aria-hidden="true">
              <ChuteIcon size={28} />
            </div>
            <div className="titles">
              <div className="status-line">
                <span className={'live-dot' + (active ? (paused ? ' paused' : ' working') : '')} aria-hidden="true" />
                <span className="status-text">{status.text || 'Ready'}</span>
                <span className="speed-chip" title={`Cursor: ${cursorSpeed}`}>
                  {modelSpeed === 'fastest' ? 'Fastest' : 'Default'}
                </span>
                {active && vision && (
                  <span className="vision-chip" title="Live screen vision loop">
                    {vision.fps.toFixed(1)} fps · {vision.delivered} sent
                  </span>
                )}
              </div>
              <div className="say-line">{say}</div>
            </div>
          </div>
          <div className="head-right">
            {listening && !expanded && (
              <div className="wave mini" title="Listening — click to mute" onClick={stopVoice}>
                <i />
                <i />
                <i />
                <i />
              </div>
            )}
            {active && !expanded && (
              <button className="pill stop" type="button" onClick={() => panelApi.stop()}>
                Stop
              </button>
            )}
            <button className="icon-btn" id="expandBtn" type="button" title={expanded ? 'Collapse' : 'Expand'} aria-label={expanded ? 'Collapse' : 'Expand'} onClick={toggleExpanded}>
              <ChevronIcon size={15} />
            </button>
            <button className="icon-btn" type="button" title="Minimize" aria-label="Minimize" onClick={minimize}>
              ✕
            </button>
          </div>
        </header>

        {review && (
          <div key={review.id} className="review">
            <div className="review-main">
              <div className="review-title">{review.title || (review.kind === 'usage' ? 'Usage' : 'Review')}</div>
              <div className="review-text">{review.message || 'A review is pending. Click or press a key when ready.'}</div>
            </div>
            <div className="review-actions">
              <button className="pill ghost" type="button" onClick={() => panelApi.cancel()}>
                {review.kind === 'usage' ? 'Stop' : 'Cancel'}
              </button>
              <button className="pill ok" type="button" onClick={() => panelApi.approve()}>
                {review.kind === 'usage' ? 'Continue' : 'Confirm'}
              </button>
            </div>
            {review.ms > 0 && (
              <div className="review-progress">
                <i style={{ animationDuration: review.ms + 'ms' }} />
              </div>
            )}
          </div>
        )}

        <div className="body">
          <div className="input-row">
            <input
              ref={inputRef}
              type="text"
              value={text}
              placeholder={placeholder}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            <button className={'mic' + (voiceOn ? ' live' : '')} type="button" title="Voice (Ctrl+D)" aria-label="Voice" onClick={onMic}>
              <MicIcon size={16} />
            </button>
            <button className="pill primary" type="button" onClick={submit}>
              Send
            </button>
          </div>

          <div className="controls-row">
            <div className="mode-switch">
              <button className={'mode-btn' + (mode === 'type' ? ' active' : '')} type="button" onClick={() => changeMode('type')}>
                Type
              </button>
              <button className={'mode-btn' + (mode === 'voice' ? ' active' : '')} type="button" onClick={() => changeMode('voice')}>
                Voice
              </button>
              <span className="hint">Ctrl+D</span>
            </div>
            {voiceOn && (
              <div className="wave" title="Listening — click to stop listening" onClick={stopVoice}>
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
              </div>
            )}
            <button
              className="pill speed-pill"
              type="button"
              title="Cursor speed — click to change"
              onClick={cycleCursorSpeed}
            >
              Cursor: {cursorLabel}
            </button>
            <div className="usage" title="Session budget use">
              <div className="usage-bar">
                <i className={pct >= 50 ? 'warn' : undefined} style={{ width: pct + '%' }} />
              </div>
              <span>{usageLabel}</span>
            </div>
            {active && (
              <button
                className={'pill' + (paused ? ' ghost' : '')}
                type="button"
                onClick={() => (paused ? panelApi.resume() : panelApi.pause())}
              >
                {paused ? 'Resume' : 'Pause'}
              </button>
            )}
            {active && (
              <button className="pill stop" type="button" onClick={() => panelApi.stop()}>
                Stop
              </button>
            )}
          </div>
        </div>

        {toast && <div className="toast">{toast.text}</div>}
      </div>
    </div>
  );
}
