import { useEffect, useState, type FormEvent, type JSX } from 'react';
import { PROVIDER_KINDS, PROVIDER_PRESETS } from '../../shared/defaults';
import type {
  AuditEntry,
  CursorSpeed,
  LocalDownloadProgress,
  LocalSetupStatus,
  ModelSpeed,
  PlatformCapabilities,
  ProviderKind,
  PublicConfig,
  ThemeMode,
  VisionDetail,
} from '../../shared/types';
import { shellApi } from './api';

interface FormState {
  provider: ProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  transcribeModel: string;
  visionDetail: VisionDetail;
  modelSpeed: ModelSpeed;
  cursorSpeed: CursorSpeed;
  shortcut: string;
  stopShortcut: string;
  confirmDelete: boolean;
  confirmSend: boolean;
  confirmPayment: boolean;
  confirmShell: boolean;
  confirmModelRequest: boolean;
  reviewMs: string;
  budgetUsd: string;
  inputPricePerM: string;
  outputPricePerM: string;
  overlayTextColor: string;
  overlayBackgroundColor: string;
  overlayBackgroundOpacity: string;
  overlayAccentColor: string;
  overlayFontSize: string;
  panelOpacity: string;
  saveTranscript: boolean;
  saveFrames: boolean;
  saveAuditLog: boolean;
  speakReplies: boolean;
  theme: ThemeMode;
  customInstructions: string;
  visionFps: string;
  visionScale: string;
  visionDiffThreshold: string;
  visionMaxWidth: string;
  visionJpegQuality: string;
  visionChangeOnly: boolean;
}

function formFromConfig(cfg: PublicConfig): FormState {
  return {
    provider: cfg.provider,
    baseUrl: cfg.baseUrl,
    apiKey: '',
    model: cfg.model,
    transcribeModel: cfg.transcribeModel,
    visionDetail: cfg.visionDetail,
    modelSpeed: cfg.modelSpeed,
    cursorSpeed: cfg.cursorSpeed,
    shortcut: cfg.shortcut,
    stopShortcut: cfg.stopShortcut,
    confirmDelete: cfg.confirmDelete,
    confirmSend: cfg.confirmSend,
    confirmPayment: cfg.confirmPayment,
    confirmShell: cfg.confirmShell,
    confirmModelRequest: cfg.confirmModelRequest,
    reviewMs: String(cfg.reviewMs),
    budgetUsd: String(cfg.budgetUsd),
    inputPricePerM: String(cfg.inputPricePerM),
    outputPricePerM: String(cfg.outputPricePerM),
    overlayTextColor: cfg.overlay.textColor,
    overlayBackgroundColor: cfg.overlay.backgroundColor,
    overlayBackgroundOpacity: String(cfg.overlay.backgroundOpacity),
    overlayAccentColor: cfg.overlay.accentColor,
    overlayFontSize: String(cfg.overlay.fontSize),
    panelOpacity: String(cfg.panelOpacity),
    saveTranscript: cfg.saveTranscript,
    saveFrames: cfg.saveFrames,
    saveAuditLog: cfg.saveAuditLog,
    speakReplies: cfg.speakReplies,
    theme: cfg.theme,
    customInstructions: cfg.customInstructions,
    visionFps: String(cfg.vision.fps),
    visionScale: String(cfg.vision.scale),
    visionDiffThreshold: String(cfg.vision.diffThreshold),
    visionMaxWidth: String(cfg.vision.maxWidth),
    visionJpegQuality: String(cfg.vision.jpegQuality),
    visionChangeOnly: cfg.vision.changeOnly,
  };
}

interface Props {
  config: PublicConfig;
  onClose: () => void;
  onSaved: (config: PublicConfig) => void;
}

export function SettingsDialog({ config, onClose, onSaved }: Props): JSX.Element {
  const [form, setForm] = useState<FormState>(() => formFromConfig(config));
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [caps, setCaps] = useState<PlatformCapabilities | null>(null);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [localSetup, setLocalSetup] = useState<LocalSetupStatus | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [download, setDownload] = useState<LocalDownloadProgress | null>(null);

  useEffect(() => {
    void shellApi.capabilities().then(setCaps).catch(() => {});
    void shellApi.auditLog().then(setAuditEntries).catch(() => {});
    void shellApi.localSetup().then(setLocalSetup).catch(() => {});
    return shellApi.onEvent((event) => {
      if (event.type !== 'local-download') return;
      setDownload(event.progress);
      if (event.progress.done) {
        setDownloading(false);
        void shellApi.localSetup().then(setLocalSetup).catch(() => {});
      }
    });
  }, []);

  async function downloadRecommended(model: string): Promise<void> {
    if (downloading) return;
    setDownloading(true);
    setDownload({ model, status: 'starting', done: false });
    const result = await shellApi.downloadLocalModel(model).catch((err: unknown) => ({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }));
    if (!result.ok) {
      setDownloading(false);
      setDownload({ model, status: 'error', done: true, error: result.error || 'Download failed.' });
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]): void => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const num = (value: string, fallback: number): number => {
    if (value.trim() === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };

  async function save(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setStatus('');
    const patch: Record<string, unknown> = {
      provider: form.provider,
      baseUrl: form.baseUrl.trim(),
      model: form.model.trim(),
      transcribeModel: form.transcribeModel.trim(),
      visionDetail: form.visionDetail,
      modelSpeed: form.modelSpeed,
      cursorSpeed: form.cursorSpeed,
      shortcut: form.shortcut.trim(),
      stopShortcut: form.stopShortcut.trim(),
      confirmDelete: form.confirmDelete,
      confirmSend: form.confirmSend,
      confirmPayment: form.confirmPayment,
      confirmShell: form.confirmShell,
      confirmModelRequest: form.confirmModelRequest,
      reviewMs: num(form.reviewMs, 4000),
      budgetUsd: num(form.budgetUsd, 1),
      inputPricePerM: num(form.inputPricePerM, 0),
      outputPricePerM: num(form.outputPricePerM, 0),
      overlay: {
        textColor: form.overlayTextColor,
        backgroundColor: form.overlayBackgroundColor,
        backgroundOpacity: num(form.overlayBackgroundOpacity, 0.92),
        accentColor: form.overlayAccentColor,
        fontSize: num(form.overlayFontSize, 15),
      },
      panelOpacity: num(form.panelOpacity, 0.96),
      saveTranscript: form.saveTranscript,
      saveFrames: form.saveFrames,
      saveAuditLog: form.saveAuditLog,
      speakReplies: form.speakReplies,
      theme: form.theme,
      customInstructions: form.customInstructions,
      vision: {
        fps: num(form.visionFps, 3),
        scale: num(form.visionScale, 0.75),
        diffThreshold: num(form.visionDiffThreshold, 0.025),
        maxWidth: num(form.visionMaxWidth, 1280),
        jpegQuality: num(form.visionJpegQuality, 68),
        changeOnly: form.visionChangeOnly,
      },
    };
    const key = form.apiKey.trim();
    if (key) patch.apiKey = key;
    try {
      const saved = await shellApi.saveConfig(patch);
      onSaved(saved);
      setStatus('Saved.');
      setTimeout(onClose, 350);
    } catch (err) {
      setStatus('Could not save: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setSaving(false);
    }
  }

  const preset = PROVIDER_PRESETS[form.provider];
  const recommended = localSetup?.recommendation;
  const recommendedInstalled = Boolean(
    recommended &&
      localSetup?.installed.some((m) => {
        const norm = (s: string): string => (s.includes(':') ? s : `${s}:latest`).toLowerCase();
        return norm(m) === norm(recommended.model);
      }),
  );
  const downloadPercent = download?.percent ?? 0;

  return (
    <div
      className="settings-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="settings" onSubmit={save}>
        <div className="settings-head">
          <h2>Settings</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="settings-body">
          <div className="group">
            <div className="group-title">Model provider</div>
            <label>
              Provider
              <select
                value={form.provider}
                onChange={(e) => {
                  const provider = e.target.value as ProviderKind;
                  const p = PROVIDER_PRESETS[provider];
                  setForm((prev) => ({ ...prev, provider, baseUrl: p.baseUrl, model: p.model }));
                }}
              >
                {PROVIDER_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {PROVIDER_PRESETS[kind].label}
                  </option>
                ))}
              </select>
              <span className="field-hint">{preset.hint}</span>
            </label>
            {localSetup && recommended ? (
              <div className="local-card">
                <div className="local-card-head">
                  <strong>Run it fully on this computer</strong>
                  <span className="field-hint">
                    {localSetup.hardware.cpuModel}, {localSetup.hardware.cores} cores, {localSetup.hardware.totalRamGb} GB RAM
                    {localSetup.hardware.gpuName
                      ? `, ${localSetup.hardware.gpuName} (${localSetup.hardware.vramGb ?? '?'} GB VRAM)`
                      : ''}
                  </span>
                </div>
                <div className="field-hint">
                  Suggested for your computer: <strong>{recommended.label}</strong> ({recommended.model}, about{' '}
                  {recommended.sizeGb} GB). {recommended.reason}
                </div>
                {localSetup.ollamaRunning ? (
                  <div className="row2">
                    {recommendedInstalled ? (
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => {
                          const p = PROVIDER_PRESETS.ollama;
                          setForm((prev) => ({ ...prev, provider: 'ollama', baseUrl: p.baseUrl, model: recommended.model }));
                        }}
                      >
                        Use {recommended.model}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn primary"
                        disabled={downloading}
                        onClick={() => void downloadRecommended(recommended.model)}
                      >
                        {downloading ? 'Downloading…' : `Download ${recommended.label} (${recommended.sizeGb} GB)`}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="field-hint">
                    Local download needs Ollama. Install it from ollama.com, start Ollama, then reopen Settings.
                  </div>
                )}
                {download && download.model === recommended.model && (downloading || download.error) ? (
                  <div className="local-progress">
                    {download.error ? (
                      <span className="local-error">{download.error}</span>
                    ) : (
                      <>
                        <div className="local-bar">
                          <div className="local-bar-fill" style={{ width: `${Math.min(100, Math.max(0, downloadPercent))}%` }} />
                        </div>
                        <span className="field-hint">
                          {download.status} {downloadPercent ? `— ${downloadPercent}%` : ''}
                        </span>
                      </>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="row2">
              <label>
                Base URL
                <input type="text" value={form.baseUrl} onChange={(e) => set('baseUrl', e.target.value)} />
              </label>
              <label>
                Model
                <input type="text" value={form.model} onChange={(e) => set('model', e.target.value)} />
              </label>
            </div>
            <div className="row2">
              <label>
                API key
                <input
                  type="password"
                  autoComplete="off"
                  value={form.apiKey}
                  placeholder={config.hasApiKey ? 'Saved — type a new key to replace' : preset.needsKey ? 'sk-…' : 'Not needed for local endpoints'}
                  onChange={(e) => set('apiKey', e.target.value)}
                />
              </label>
              <label>
                Speech-to-text model
                <input type="text" value={form.transcribeModel} onChange={(e) => set('transcribeModel', e.target.value)} />
              </label>
            </div>
            <div className="row2">
              <label>
                Vision detail
                <select value={form.visionDetail} onChange={(e) => set('visionDetail', e.target.value as VisionDetail)}>
                  <option value="auto">Auto</option>
                  <option value="low">Low (faster)</option>
                  <option value="high">High (more accurate)</option>
                </select>
              </label>
              <label>
                Model speed
                <select value={form.modelSpeed} onChange={(e) => set('modelSpeed', e.target.value as ModelSpeed)}>
                  <option value="default">Default</option>
                  <option value="fastest">Fastest (shorter settle pause)</option>
                </select>
              </label>
            </div>
            <p className="note">
              Any OpenAI-compatible Chat Completions endpoint works. For a local server, start Ollama or llama.cpp and pick it
              above. The key is stored only on this computer, or set OPENAI_API_KEY in the environment.
            </p>
          </div>

          <div className="group">
            <div className="group-title">Continuous screen vision</div>
            <div className="row4">
              <label>
                Frame rate (FPS)
                <input type="number" min="1" max="10" step="1" value={form.visionFps} onChange={(e) => set('visionFps', e.target.value)} />
              </label>
              <label>
                Scale
                <input type="number" min="0.2" max="1" step="0.05" value={form.visionScale} onChange={(e) => set('visionScale', e.target.value)} />
              </label>
              <label>
                Change threshold
                <input
                  type="number"
                  min="0.002"
                  max="0.5"
                  step="0.005"
                  value={form.visionDiffThreshold}
                  onChange={(e) => set('visionDiffThreshold', e.target.value)}
                />
              </label>
              <label>
                Max width (px)
                <input
                  type="number"
                  min="320"
                  max="3840"
                  step="40"
                  value={form.visionMaxWidth}
                  onChange={(e) => set('visionMaxWidth', e.target.value)}
                />
              </label>
            </div>
            <div className="row2">
              <label>
                JPEG quality
                <input
                  type="number"
                  min="30"
                  max="95"
                  step="1"
                  value={form.visionJpegQuality}
                  onChange={(e) => set('visionJpegQuality', e.target.value)}
                />
              </label>
              <label className="check check-inline">
                <input type="checkbox" checked={form.visionChangeOnly} onChange={(e) => set('visionChangeOnly', e.target.checked)} />
                Send frames only when the screen changes
              </label>
            </div>
            <p className="note">
              Frames are captured at this FPS, scaled and compared in memory. Unchanged frames are dropped. A heartbeat frame is
              still sent on a static screen. Frames are never written to disk unless you turn on frame saving below.
            </p>
          </div>

          <div className="group">
            <div className="group-title">Cursor, shortcuts and safety</div>
            <div className="row2">
              <label>
                Cursor speed
                <select value={form.cursorSpeed} onChange={(e) => set('cursorSpeed', e.target.value as CursorSpeed)}>
                  <option value="slow">Slow — easy to follow</option>
                  <option value="default">Default</option>
                  <option value="fastest">Fastest</option>
                </select>
              </label>
              <label>
                Review timer (ms, 0 = manual)
                <input type="number" min="0" max="30000" step="250" value={form.reviewMs} onChange={(e) => set('reviewMs', e.target.value)} />
              </label>
            </div>
            <div className="row2">
              <label>
                Panel shortcut (start)
                <input type="text" value={form.shortcut} onChange={(e) => set('shortcut', e.target.value)} placeholder="Control+Space" />
              </label>
              <label>
                Stop shortcut
                <input type="text" value={form.stopShortcut} onChange={(e) => set('stopShortcut', e.target.value)} placeholder="CommandOrControl+Alt+X" />
              </label>
            </div>
            <div className="checks">
              <label className="check">
                <input type="checkbox" checked={form.confirmDelete} onChange={(e) => set('confirmDelete', e.target.checked)} />
                Ask before Delete keys and other delete actions
              </label>
              <label className="check">
                <input type="checkbox" checked={form.confirmSend} onChange={(e) => set('confirmSend', e.target.checked)} />
                Ask before Enter and other send or submit actions
              </label>
              <label className="check">
                <input type="checkbox" checked={form.confirmPayment} onChange={(e) => set('confirmPayment', e.target.checked)} />
                Ask before payments, purchases and transactions
              </label>
              <label className="check">
                <input type="checkbox" checked={form.confirmShell} onChange={(e) => set('confirmShell', e.target.checked)} />
                Ask before running shell, terminal or command-line actions
              </label>
              <label className="check">
                <input type="checkbox" checked={form.confirmModelRequest} onChange={(e) => set('confirmModelRequest', e.target.checked)} />
                Ask when the AI requests a confirmation for any other high-consequence step
              </label>
            </div>
            <div className="row4">
              <label>
                Session budget (USD)
                <input type="number" min="0" step="0.1" value={form.budgetUsd} onChange={(e) => set('budgetUsd', e.target.value)} />
              </label>
              <label>
                Input $ / 1M tokens
                <input type="number" min="0" step="0.01" value={form.inputPricePerM} onChange={(e) => set('inputPricePerM', e.target.value)} />
              </label>
              <label>
                Output $ / 1M tokens
                <input type="number" min="0" step="0.01" value={form.outputPricePerM} onChange={(e) => set('outputPricePerM', e.target.value)} />
              </label>
            </div>
          </div>

          <div className="group">
            <div className="group-title">Overlay text and colors</div>
            <div className="row4">
              <label>
                Text color
                <input type="color" value={form.overlayTextColor} onChange={(e) => set('overlayTextColor', e.target.value)} />
              </label>
              <label>
                Background color
                <input type="color" value={form.overlayBackgroundColor} onChange={(e) => set('overlayBackgroundColor', e.target.value)} />
              </label>
              <label>
                Accent color
                <input type="color" value={form.overlayAccentColor} onChange={(e) => set('overlayAccentColor', e.target.value)} />
              </label>
              <label>
                Font size (px)
                <input type="number" min="10" max="48" step="1" value={form.overlayFontSize} onChange={(e) => set('overlayFontSize', e.target.value)} />
              </label>
            </div>
            <div className="row2">
              <label>
                Background opacity: {Math.round(num(form.overlayBackgroundOpacity, 0.92) * 100)}%
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.02"
                  value={form.overlayBackgroundOpacity}
                  onChange={(e) => set('overlayBackgroundOpacity', e.target.value)}
                />
              </label>
              <label>
                Panel opacity: {Math.round(num(form.panelOpacity, 0.96) * 100)}%
                <input type="range" min="0.3" max="1" step="0.02" value={form.panelOpacity} onChange={(e) => set('panelOpacity', e.target.value)} />
              </label>
            </div>
            <p className="note">You can also ask the agent in chat, for example: "Turn the overlay text red and the background darker."</p>
          </div>

          <div className="group">
            <div className="group-title">Privacy and custom instructions</div>
            <div className="row2">
              <label>
                Appearance theme
                <select value={form.theme} onChange={(e) => set('theme', e.target.value as ThemeMode)}>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                  <option value="system">System</option>
                </select>
              </label>
            </div>
            <div className="checks">
              <label className="check">
                <input type="checkbox" checked={form.saveTranscript} onChange={(e) => set('saveTranscript', e.target.checked)} />
                Keep a text transcript of tasks on this computer (off by default; frames and audio are never saved)
              </label>
              <label className="check">
                <input type="checkbox" checked={form.saveAuditLog} onChange={(e) => set('saveAuditLog', e.target.checked)} />
                Save redacted security &amp; action audit log to disk
              </label>
              <label className="check">
                <input type="checkbox" checked={form.saveFrames} onChange={(e) => set('saveFrames', e.target.checked)} />
                Opt in: save the latest frame sent to the model in the app data folder (debug)
              </label>
              <label className="check">
                <input type="checkbox" checked={form.speakReplies} onChange={(e) => set('speakReplies', e.target.checked)} />
                Speak replies in voice mode
              </label>
            </div>
            <label>
              Custom instructions
              <textarea
                rows={3}
                value={form.customInstructions}
                placeholder="Example: Use Chrome for web tasks. Keep replies short."
                onChange={(e) => set('customInstructions', e.target.value)}
              />
            </label>
          </div>

          <div className="group">
            <div className="group-title">Platform capabilities &amp; permissions</div>
            {caps ? (
              <div className="checks">
                <div className="note">
                  OS: <strong>{caps.platform}</strong> ({caps.displayServer})
                </div>
                <div className="note">
                  Screen capture: {caps.screenCapture.available ? '✓' : '✕'} {caps.screenCapture.backend} — {caps.screenCapture.note}
                </div>
                <div className="note">
                  Mouse &amp; keyboard: {caps.inputControl.available ? '✓' : '✕'} {caps.inputControl.backend} — {caps.inputControl.note}
                </div>
                <div className="note">
                  Global shortcuts: {caps.globalShortcuts.available ? '✓' : '✕'} {caps.globalShortcuts.note}
                </div>
                <div className="note">
                  Double-Esc watcher: {caps.doubleEscWatcher.available ? '✓' : '✕'} {caps.doubleEscWatcher.note}
                </div>
                <div className="note">
                  Microphone: {caps.microphone.available ? '✓' : '✕'} {caps.microphone.note}
                </div>
              </div>
            ) : (
              <p className="note">Probing platform capabilities…</p>
            )}
          </div>

          <div className="group">
            <div className="group-title">Security &amp; audit log</div>
            <div className="row2">
              <button
                type="button"
                className="btn ghost"
                onClick={() => void shellApi.auditLog().then(setAuditEntries)}
              >
                Refresh log
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => void shellApi.clearAuditLog().then(() => setAuditEntries([]))}
              >
                Clear log
              </button>
            </div>
            {auditEntries.length === 0 ? (
              <p className="note">No audit events recorded in this session yet.</p>
            ) : (
              <div style={{ maxHeight: 140, overflow: 'auto', fontSize: 12, marginTop: 8 }}>
                {auditEntries.slice(0, 25).map((entry) => (
                  <div key={entry.id} style={{ padding: '3px 0', borderBottom: '1px solid var(--line)' }}>
                    <strong>[{entry.level}]</strong> {entry.category}: {entry.message}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="group">
            <div className="group-title">About Open Skydive</div>
            <p className="note">
              <strong>Open Skydive v2.0.0</strong> — Open-source (Apache-2.0) cross-platform AI computer-use desktop agent.
              Independent implementation inspired by OpenAI Skydive. Repository:{' '}
              https://github.com/mdsabibahamedsad/Open-Skydive
            </p>
          </div>
        </div>

        <div className="settings-foot">
          <span className="settings-status">{status}</span>
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </form>
    </div>
  );
}
