import { contextBridge, ipcRenderer } from 'electron';
import type { OverlayApi } from '../shared/api';
import type { OverlayEvent, OverlaySnapshot } from '../shared/types';

function onEvent(cb: (event: OverlayEvent) => void): () => void {
  const listener = (_e: Electron.IpcRendererEvent, data: OverlayEvent): void => cb(data);
  ipcRenderer.on('overlay:event', listener);
  return () => ipcRenderer.removeListener('overlay:event', listener);
}

const api: OverlayApi = {
  onEvent,
  snapshot: () => ipcRenderer.invoke('overlay:snapshot') as Promise<OverlaySnapshot>,
  setInteractive: (interactive: boolean) => ipcRenderer.send('overlay:interactive', !!interactive),
  removeAnnotation: (id: number) => ipcRenderer.send('overlay:remove-annotation', id),
  reviewResult: (id: number, ok: boolean) => ipcRenderer.send('review:result', { id, ok }),
};

contextBridge.exposeInMainWorld('skydive', api);
