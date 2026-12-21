// Spark desktop entry point: window, lifecycle and service wiring.
// The actual features live in main/services/*.
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');

const { createStore } = require('./lib/store');
const { createProviders } = require('./main/services/providers');
const { createCloud } = require('./main/services/cloud');
const { createGeneration } = require('./main/services/generation');
const { createChats } = require('./main/services/chats');
const { createMenus } = require('./main/services/menus');

const store = createStore(app.getPath('userData'));

// Carry settings over from the app's previous name ("Idea Generator").
store.migrateConfigFrom(path.join(path.dirname(store.dir), 'Idea Generator', 'config.json'));

// ---------- Services (each registers its own IPC handlers) ----------
const providers = createProviders({ store, ipcMain });
const cloud = createCloud({ store, ipcMain, app });
createGeneration({ store, ipcMain, providers, cloud });
createChats({ store, ipcMain, cloud });
createMenus({ ipcMain });

ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:open-data-folder', () => shell.openPath(store.dir));

// ---------- Window ----------
function createWindow() {
  const state = store.readState();
  const saved = state.window || {};
  const win = new BrowserWindow({
    width: saved.width || 1100,
    height: saved.height || 820,
    x: saved.x,
    y: saved.y,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: '#0e1116',
    title: 'Spark',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  if (saved.maximized) win.maximize();
  win.on('close', () => {
    const bounds = win.getBounds();
    store.writeState({
      ...store.readState(),
      window: { ...bounds, maximized: win.isMaximized() }
    });
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  return win;
}

// ---------- Lifecycle ----------
app.whenReady().then(async () => {
  await providers.protectStoredKeys();
  createWindow();

  // Packaged installs keep themselves up to date from GitHub Releases.
  if (app.isPackaged) {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  }

  // Background sync every few minutes when signed in.
  if (store.readState().cloudSession) {
    cloud.runCloudSync().catch(() => {});
    setInterval(() => cloud.runCloudSync().catch(() => {}), 5 * 60 * 1000);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
