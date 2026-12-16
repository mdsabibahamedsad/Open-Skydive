export type InputAction =
  | { type: 'move'; x: number; y: number; ms: number }
  | { type: 'click'; x: number; y: number; ms: number; right: boolean; count: number }
  | { type: 'drag'; x: number; y: number; x2: number; y2: number; ms: number }
  | { type: 'type'; text: string }
  | { type: 'scroll'; dy: number }
  | { type: 'key'; keys: string }
  | { type: 'ping' };

/** Mouse and keyboard executor for the local machine. */
export interface InputExecutor {
  /** Name of the backend, for logs and diagnostics. */
  readonly backend: string;
  start(): Promise<void>;
  run(action: InputAction): Promise<void>;
  stop(): void;
}
