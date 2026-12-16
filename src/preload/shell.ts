import { contextBridge, ipcRenderer } from 'electron';
import type { ShellApi } from '../shared/api';
import type {
  AuditEntry,
  LocalSetupStatus,
  PlatformCapabilities,
  PublicConfig,
  SessionRecord,
  ShellEvent,
  ShellSnapshot,
} from '../shared/types';

function onEvent(cb: (event: ShellEvent) => void): () => void {
  const listener = (_e: Electron.IpcRendererEvent, data: ShellEvent): void => cb(data);
  ipcRenderer.on('app:event', listener);
  return () => ipcRenderer.removeListener('app:event', listener);
}

const api: ShellApi = {
  onEvent,
  snapshot: () => ipcRenderer.invoke('app:snapshot') as Promise<ShellSnapshot>,
  getConfig: () => ipcRenderer.invoke('config:get') as Promise<PublicConfig>,
  saveConfig: (patch: unknown) => ipcRenderer.invoke('config:save', patch) as Promise<PublicConfig>,
  sessions: () => ipcRenderer.invoke('sessions:list') as Promise<SessionRecord[]>,
  start: (goal: string) => ipcRenderer.send('session:start', goal),
  instruction: (text: string) => ipcRenderer.send('session:instruction', text),
  stop: () => ipcRenderer.send('session:stop'),
  resume: () => ipcRenderer.send('session:resume'),
  newSession: () => ipcRenderer.send('session:new'),
  deleteSession: (id: string) => ipcRenderer.send('sessions:delete', id),
  openPanel: () => ipcRenderer.send('panel:show'),
  capabilities: () => ipcRenderer.invoke('app:capabilities') as Promise<PlatformCapabilities>,
  auditLog: () => ipcRenderer.invoke('audit:list') as Promise<AuditEntry[]>,
  clearAuditLog: () => ipcRenderer.invoke('audit:clear') as Promise<void>,
  localSetup: () => ipcRenderer.invoke('local:setup') as Promise<LocalSetupStatus>,
  downloadLocalModel: (model: string) =>
    ipcRenderer.invoke('local:download', model) as Promise<{ ok: boolean; error?: string }>,
};

contextBridge.exposeInMainWorld('skydive', api);
