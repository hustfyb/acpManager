import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import {
  SessionManager,
  Store,
  type AppConfig,
  type CreateSessionInput,
  type HostProfile,
} from '@acp-manager/core';
import { log } from './logger.js';

// ---- earliest possible diagnostics (before anything else) ----
log.initEarly();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDebug =
  process.env.ACP_DEBUG === '1' ||
  process.argv.includes('--debug') ||
  process.argv.includes('--acp-debug');

process.on('uncaughtException', (err) => {
  log.exception('uncaughtException', err);
  try {
    dialog.showErrorBox(
      'acpManager crashed (uncaughtException)',
      `${err.message}\n\nLogs:\n${log.getLogPaths().join('\n')}`,
    );
  } catch {
    /* ignore */
  }
});

process.on('unhandledRejection', (reason) => {
  log.exception('unhandledRejection', reason);
});

let mainWindow: BrowserWindow | null = null;
let manager: SessionManager;

function dataDir() {
  return path.join(app.getPath('userData'), 'acp-data');
}

/** Resolve packaged vs dev resource roots correctly on Windows. */
function resolveRendererHtml(): string {
  if (process.env.VITE_DEV_SERVER_URL) {
    return process.env.VITE_DEV_SERVER_URL;
  }

  const candidates = [
    // electron-builder: app.asar/dist/index.html
    path.join(app.getAppPath(), 'dist', 'index.html'),
    // __dirname = .../dist-electron
    path.join(__dirname, '..', 'dist', 'index.html'),
    // loose layout next to exe (unpacked edge cases)
    path.join(process.resourcesPath, 'app.asar', 'dist', 'index.html'),
    path.join(process.resourcesPath, 'app', 'dist', 'index.html'),
    path.join(process.resourcesPath, 'dist', 'index.html'),
  ];

  for (const p of candidates) {
    log.info(`renderer candidate: ${p} exists=${existsSync(p)}`);
    if (existsSync(p)) return p;
  }

  const msg = `Renderer index.html not found. Tried:\n${candidates.join('\n')}`;
  log.error(msg);
  throw new Error(msg);
}

function resolvePreload(): string {
  const candidates = [
    path.join(__dirname, 'preload.mjs'),
    path.join(__dirname, 'preload.js'),
    path.join(app.getAppPath(), 'dist-electron', 'preload.mjs'),
  ];
  for (const p of candidates) {
    log.info(`preload candidate: ${p} exists=${existsSync(p)}`);
    if (existsSync(p)) return p;
  }
  throw new Error(`preload not found: ${candidates.join(' | ')}`);
}

function createWindow() {
  const preload = resolvePreload();
  log.info(`using preload: ${preload}`);

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: isDebug ? 'acpManager [DEBUG]' : 'acpManager',
    backgroundColor: '#0f1419',
    show: false,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    log.info('window ready-to-show');
    mainWindow?.show();
  });

  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    log.error(`did-fail-load code=${code} desc=${desc} url=${url}`);
    dialog.showErrorBox(
      'acpManager failed to load UI',
      `code=${code}\n${desc}\n${url}\n\nLogs:\n${log.getLogPaths().join('\n')}`,
    );
  });

  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    log.error(`render-process-gone: ${JSON.stringify(details)}`);
  });

  const target = resolveRendererHtml();
  if (target.startsWith('http')) {
    log.info(`loadURL ${target}`);
    void mainWindow.loadURL(target);
  } else {
    log.info(`loadFile ${target}`);
    void mainWindow.loadFile(target);
  }

  if (isDebug || process.env.VITE_DEV_SERVER_URL) {
    mainWindow.webContents.openDevTools({ mode: 'bottom' });
    log.info('DevTools opened (debug mode)');
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
}

function broadcast(channel: string, payload: unknown) {
  mainWindow?.webContents.send(channel, payload);
}

function registerIpc() {
  ipcMain.handle('config:get', () => manager.getConfig());
  ipcMain.handle('config:save', (_e, cfg: AppConfig) => manager.saveConfig(cfg));
  ipcMain.handle('hosts:upsert', (_e, host: HostProfile) => manager.upsertHost(host));
  ipcMain.handle('hosts:remove', (_e, hostId: string) => manager.removeHost(hostId));
  ipcMain.handle('sessions:list', () => manager.listSessions());
  ipcMain.handle('sessions:transcript', (_e, sessionId: string) => manager.getTranscript(sessionId));
  ipcMain.handle('sessions:create', async (_e, input: CreateSessionInput) => {
    log.info(`sessions:create ${JSON.stringify(input)}`);
    return manager.createSession(input);
  });
  ipcMain.handle('sessions:prompt', async (_e, sessionId: string, text: string) => {
    return manager.sendPrompt(sessionId, text);
  });
  ipcMain.handle('sessions:stop', async (_e, sessionId: string) => manager.stopSession(sessionId));
  ipcMain.handle('sessions:delete', (_e, sessionId: string) => {
    manager.deleteSession(sessionId);
  });
  ipcMain.handle(
    'sessions:permission',
    (_e, sessionId: string, requestId: string, allow: boolean) => {
      manager.resolvePermission(sessionId, requestId, allow);
    },
  );
  ipcMain.handle('sessions:isLive', (_e, sessionId: string) => manager.isLive(sessionId));
  ipcMain.handle('app:paths', () => ({
    userData: app.getPath('userData'),
    dataDir: dataDir(),
    cwd: process.cwd(),
    platform: process.platform,
    logPaths: log.getLogPaths(),
    isPackaged: app.isPackaged,
    appPath: app.getAppPath(),
    resourcesPath: process.resourcesPath,
    debug: isDebug,
  }));
  ipcMain.handle('app:open-log-dir', async () => {
    const paths = log.getLogPaths();
    if (paths[0]) await shell.showItemInFolder(paths[0]);
    return paths;
  });
}

async function bootstrap() {
  log.info('bootstrap start');
  log.info(`isPackaged=${app.isPackaged}`);
  log.info(`getAppPath=${app.getAppPath()}`);
  log.info(`resourcesPath=${process.resourcesPath}`);
  log.info(`__dirname=${__dirname}`);

  log.attachUserData(app.getPath('userData'));

  try {
    const store = new Store(dataDir());
    manager = new SessionManager(store);
    manager.on('event', (event) => broadcast('session:event', event));
    registerIpc();
    createWindow();
    log.info('bootstrap ok');
  } catch (e) {
    log.exception('bootstrap failed', e);
    dialog.showErrorBox(
      'acpManager failed to start',
      `${e instanceof Error ? e.message : String(e)}\n\nLogs:\n${log.getLogPaths().join('\n')}`,
    );
    app.quit();
  }
}

app
  .whenReady()
  .then(() => bootstrap())
  .catch((e) => {
    log.exception('whenReady failed', e);
    try {
      dialog.showErrorBox(
        'acpManager whenReady failed',
        `${e instanceof Error ? e.message : String(e)}\n\nLogs:\n${log.getLogPaths().join('\n')}`,
      );
    } catch {
      /* ignore */
    }
    app.quit();
  });

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    try {
      createWindow();
    } catch (e) {
      log.exception('activate createWindow', e);
    }
  }
});

app.on('window-all-closed', () => {
  log.info('window-all-closed');
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  log.info('will-quit');
});
