import { contextBridge, ipcRenderer } from 'electron';

export type Api = {
  getConfig: () => Promise<unknown>;
  saveConfig: (cfg: unknown) => Promise<unknown>;
  upsertHost: (host: unknown) => Promise<unknown>;
  removeHost: (hostId: string) => Promise<unknown>;
  listSessions: () => Promise<unknown>;
  getTranscript: (sessionId: string) => Promise<unknown>;
  createSession: (input: unknown) => Promise<unknown>;
  sendPrompt: (sessionId: string, text: string) => Promise<void>;
  stopSession: (sessionId: string) => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;
  resolvePermission: (sessionId: string, requestId: string, allow: boolean) => Promise<void>;
  isLive: (sessionId: string) => Promise<boolean>;
  getPaths: () => Promise<{ userData: string; dataDir: string; cwd: string; platform: string }>;
  onSessionEvent: (handler: (event: unknown) => void) => () => void;
};

const api: Api = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (cfg) => ipcRenderer.invoke('config:save', cfg),
  upsertHost: (host) => ipcRenderer.invoke('hosts:upsert', host),
  removeHost: (hostId) => ipcRenderer.invoke('hosts:remove', hostId),
  listSessions: () => ipcRenderer.invoke('sessions:list'),
  getTranscript: (sessionId) => ipcRenderer.invoke('sessions:transcript', sessionId),
  createSession: (input) => ipcRenderer.invoke('sessions:create', input),
  sendPrompt: (sessionId, text) => ipcRenderer.invoke('sessions:prompt', sessionId, text),
  stopSession: (sessionId) => ipcRenderer.invoke('sessions:stop', sessionId),
  deleteSession: (sessionId) => ipcRenderer.invoke('sessions:delete', sessionId),
  resolvePermission: (sessionId, requestId, allow) =>
    ipcRenderer.invoke('sessions:permission', sessionId, requestId, allow),
  isLive: (sessionId) => ipcRenderer.invoke('sessions:isLive', sessionId),
  getPaths: () => ipcRenderer.invoke('app:paths'),
  onSessionEvent: (handler) => {
    const listener = (_: Electron.IpcRendererEvent, event: unknown) => handler(event);
    ipcRenderer.on('session:event', listener);
    return () => ipcRenderer.removeListener('session:event', listener);
  },
};

contextBridge.exposeInMainWorld('acp', api);
