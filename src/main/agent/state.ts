import type { SessionState } from '../../shared/types';

/** Maximum gap between two Escape presses that counts as a double-Esc abort. */
export const DOUBLE_ESC_WINDOW_MS = 500;

const TRANSITIONS: Record<SessionState, SessionState[]> = {
  idle: ['listening', 'aborted', 'completed'],
  listening: ['observing', 'acting', 'aborted', 'completed'],
  observing: ['listening', 'acting', 'awaiting_confirmation', 'aborted', 'completed'],
  acting: ['observing', 'acting', 'listening', 'awaiting_confirmation', 'aborted', 'completed'],
  awaiting_confirmation: ['acting', 'observing', 'listening', 'aborted', 'completed'],
  aborted: ['idle', 'listening'],
  completed: ['idle', 'listening'],
};

/**
 * Event-driven session state machine.
 *
 * idle -> listening -> observing -> acting -> awaiting_confirmation -> aborted / completed
 *
 * A transition to the same state is a no-op. Any other transition must be in
 * the allowed list above, so an invalid jump fails loudly in tests.
 */
export class SessionStateMachine {
  private current: SessionState = 'idle';

  get state(): SessionState {
    return this.current;
  }

  get isTerminal(): boolean {
    return this.current === 'aborted' || this.current === 'completed';
  }

  get isActive(): boolean {
    return this.current === 'listening' || this.current === 'observing' || this.current === 'acting' || this.current === 'awaiting_confirmation';
  }

  can(next: SessionState): boolean {
    return next === this.current || TRANSITIONS[this.current].includes(next);
  }

  transition(next: SessionState): SessionState {
    if (!this.can(next)) {
      throw new Error(`Invalid session transition: ${this.current} -> ${next}`);
    }
    this.current = next;
    return this.current;
  }

  reset(): void {
    this.current = 'idle';
  }
}

/**
 * Double-Escape detector. Each press within `windowMs` of the previous press
 * fires once and resets the detector. Presses outside the window restart it.
 */
export class DoubleEscapeDetector {
  private lastPress: number | null = null;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(windowMs: number = DOUBLE_ESC_WINDOW_MS, now: () => number = () => Date.now()) {
    this.windowMs = windowMs;
    this.now = now;
  }

  /** Record one Escape press. Returns true when it completes a double press. */
  press(): boolean {
    const t = this.now();
    if (this.lastPress !== null && t - this.lastPress <= this.windowMs) {
      this.lastPress = null;
      return true;
    }
    this.lastPress = t;
    return false;
  }

  reset(): void {
    this.lastPress = null;
  }
}
