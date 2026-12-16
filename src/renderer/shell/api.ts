import type { ShellApi } from '../../shared/api';

/** The main window only talks to the shell preload bridge. */
export const shellApi = window.skydive as unknown as ShellApi;
