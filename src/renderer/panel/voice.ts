/**
 * Continuous voice input for the floating panel.
 *
 * Records short phrases from the microphone, detects speech with a simple RMS
 * threshold, transcribes each phrase with the configured provider, and sends the
 * text to the main process. Audio stays in memory and is never written to disk.
 */

import { panelApi } from './api';

export interface VoiceCallbacks {
  onListening(listening: boolean): void;
  onSay(text: string): void;
  onToast(text: string, ttl?: number): void;
}

const SPEECH_RMS = 0.035;
const SILENCE_MS = 1000;
const IDLE_RESTART_MS = 7000;
const MAX_PHRASE_MS = 14000;
const MIN_BLOB_SIZE = 1200;

function audioContextCtor(): typeof AudioContext | null {
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export class VoiceController {
  private readonly cb: VoiceCallbacks;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private data: Uint8Array<ArrayBuffer> | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private monitorTimer: ReturnType<typeof setInterval> | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private listening = false;
  private starting = false;
  /** Bumped on every start/stop so late async work from an old session is ignored. */
  private generation = 0;

  constructor(cb: VoiceCallbacks) {
    this.cb = cb;
  }

  get isListening(): boolean {
    return this.listening;
  }

  async start(): Promise<void> {
    if (this.listening || this.starting) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.cb.onToast('Microphone is not available. Use typed input.');
      return;
    }
    const Ctor = audioContextCtor();
    if (!Ctor) {
      this.cb.onToast('Microphone is not available. Use typed input.');
      return;
    }
    const gen = ++this.generation;
    this.starting = true;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      if (gen === this.generation) this.starting = false;
      this.cb.onToast('Microphone blocked: ' + (err instanceof Error ? err.message : String(err)));
      return;
    }
    // stop() was called while the permission prompt was open.
    if (gen !== this.generation) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    this.starting = false;
    this.stream = stream;
    try {
      this.ctx = new Ctor();
      const source = this.ctx.createMediaStreamSource(stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      source.connect(this.analyser);
      this.data = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
    } catch (err) {
      this.stop();
      this.cb.onToast('Could not start the microphone: ' + (err instanceof Error ? err.message : String(err)));
      return;
    }
    this.listening = true;
    this.cb.onListening(true);
    this.recordLoop(gen);
  }

  stop(): void {
    this.generation += 1;
    this.starting = false;
    this.clearTimers();
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // The recorder may already be closing.
      }
    }
    this.recorder = null;
    this.releaseStream();
    this.analyser = null;
    this.data = null;
    if (window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    if (this.listening) {
      this.listening = false;
      this.cb.onListening(false);
    }
  }

  private releaseStream(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      ctx.close().catch(() => undefined);
    }
  }

  private clearTimers(): void {
    if (this.monitorTimer) {
      clearInterval(this.monitorTimer);
      this.monitorTimer = null;
    }
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private recordLoop(gen: number): void {
    if (!this.listening || !this.stream || gen !== this.generation) return;
    this.chunks = [];
    let speech = false;
    let lastSound = Date.now();
    const started = Date.now();

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(this.stream);
    } catch (err) {
      this.cb.onToast('Could not start recording: ' + (err instanceof Error ? err.message : String(err)));
      this.stop();
      return;
    }
    this.recorder = recorder;
    recorder.ondataavailable = (e: BlobEvent) => {
      if (e.data && e.data.size) this.chunks.push(e.data);
    };
    recorder.onstop = () => {
      if (this.monitorTimer) {
        clearInterval(this.monitorTimer);
        this.monitorTimer = null;
      }
      const mime = recorder.mimeType || 'audio/webm';
      const blob = new Blob(this.chunks, { type: mime });
      this.chunks = [];
      if (gen !== this.generation) return;
      const shouldSend = speech && blob.size > MIN_BLOB_SIZE;
      const finish = async (): Promise<void> => {
        if (shouldSend) await this.transcribeBlob(blob);
        if (this.listening && gen === this.generation) {
          this.restartTimer = setTimeout(() => {
            this.restartTimer = null;
            this.recordLoop(gen);
          }, 180);
        }
      };
      void finish();
    };
    recorder.start();

    this.monitorTimer = setInterval(() => {
      const analyser = this.analyser;
      const data = this.data;
      if (!analyser || !data || !this.listening || gen !== this.generation) return;
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      const now = Date.now();
      if (rms > SPEECH_RMS) {
        speech = true;
        lastSound = now;
      }
      const silentFor = now - lastSound;
      const elapsed = now - started;
      if ((speech && silentFor > SILENCE_MS) || (!speech && elapsed > IDLE_RESTART_MS) || elapsed > MAX_PHRASE_MS) {
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // Already stopping.
          }
        }
      }
    }, 60);
  }

  private async transcribeBlob(blob: Blob): Promise<void> {
    this.cb.onSay('Hearing you…');
    try {
      const buffer = await blob.arrayBuffer();
      const result = await panelApi.transcribe(buffer, blob.type || 'audio/webm');
      if (result && result.ok && result.text) {
        const text = result.text.trim();
        if (text) {
          this.cb.onSay('You said: ' + text);
          panelApi.submit(text);
        }
      } else if (result && !result.ok) {
        this.cb.onToast('Speech failed: ' + (result.error || 'unknown error'), 6000);
      }
    } catch (err) {
      this.cb.onToast('Speech failed: ' + (err instanceof Error ? err.message : String(err)), 6000);
    }
  }
}
