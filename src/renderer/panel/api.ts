import type { PanelApi } from '../../shared/api';

/** The panel only talks to the panel preload bridge. */
export const panelApi = window.skydive as unknown as PanelApi;
