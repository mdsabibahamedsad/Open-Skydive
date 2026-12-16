import type { ThemeMode } from '../../shared/types';

export function resolveTheme(mode: ThemeMode | undefined): 'light' | 'dark' {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(mode: ThemeMode | undefined): () => void {
  const apply = (): void => {
    document.documentElement.dataset.theme = resolveTheme(mode);
  };
  apply();
  if (mode !== 'system' || !window.matchMedia) return () => {};
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', apply);
  return () => mq.removeEventListener('change', apply);
}
