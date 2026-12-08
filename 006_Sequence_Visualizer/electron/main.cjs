const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const common = app.isPackaged
  ? path.join(process.resourcesPath, 'build-common/runtime.cjs')
  : path.join(__dirname, '../../build-tools/runtime.cjs');
require(common).configure(app);

function openWindow() {
  const window = new BrowserWindow({
    width: 1360, height: 900, minWidth: 640, minHeight: 480, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.loadFile(path.join(__dirname, '../index.html'));
}
app.whenReady().then(openWindow);
app.on('window-all-closed', () => app.quit());
