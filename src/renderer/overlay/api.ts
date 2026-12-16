import type { OverlayApi } from '../../shared/api';

/** The overlay only talks to the overlay preload bridge. */
export const overlayApi = window.skydive as unknown as OverlayApi;
