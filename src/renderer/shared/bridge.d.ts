/**
 * Every window has a preload bridge named `skydive`. Each renderer casts it
 * to its own API type once in its `api.ts` file (shell, panel, or overlay).
 */
interface Window {
  skydive: unknown;
}
