import { contextBridge, ipcRenderer } from 'electron';
import type { PanelApi, TranscribeResult } from '../shared/api';
import type { CursorSpeed, PanelEvent, ShellSnapshot } from '../shared/types';

function onEvent(cb: (event: PanelEvent) => void): () => void {
  const listener = (_e: Electron.IpcRendererEvent, data: PanelEvent): void => cb(data);
  ipcRenderer.on('panel:event', listener);
  return () => ipcRenderer.removeListener('panel:event', listener);
}

const api: PanelApi = {
  onEvent,
  snapshot: () => ipcRenderer.invoke('app:snapshot') as Promise<ShellSnapshot>,
  submit: (text: string) => ipcRenderer.send('panel:submit', text),
  transcribe: (buffer: ArrayBuffer, mimeType: string) =>
    ipcRenderer.invoke('panel:transcribe', buffer, mimeType) as Promise<TranscribeResult>,
  stop: () => ipcRenderer.send('session:stop'),
  resume: () => ipcRenderer.send('session:resume'),
  pause: () => ipcRenderer.send('panel:pause'),
  setCursorSpeed: (speed: CursorSpeed) => ipcRenderer.send('panel:cursor-speed', speed),
  approve: () => ipcRenderer.send('panel:approve'),
  cancel: () => ipcRenderer.send('panel:cancel'),
  minimize: () => ipcRenderer.send('panel:minimize'),
  setExpanded: (expanded: boolean) => ipcRenderer.send('panel:expanded', !!expanded),
};

contextBridge.exposeInMainWorld('skydive', api);
