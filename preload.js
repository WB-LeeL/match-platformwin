const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  onLogMessage: (cb) => ipcRenderer.on('log-message', (_e, msg) => cb(msg)),
  sendLog: (msg) => ipcRenderer.send('log-message', msg),

  runScraper: (urls) => ipcRenderer.invoke('run-scraper', urls),
  continueScraper: () => ipcRenderer.send('continue-scraper'),
  onShowVerify: (cb) => ipcRenderer.on('show-verify', cb),

  runMatchFromContent: (csvText, commission) =>
    ipcRenderer.invoke('run-match-from-content', { csvText, commission }),

  openFile: (which) => ipcRenderer.invoke('open-file', which)
});
