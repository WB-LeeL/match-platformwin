const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, shell } = require('electron');

const scraper = require('./scripts/scraper');
const matcher = require('./scripts/matcher');

let mainWindow = null;
let continueResolve = null;

// 可写数据目录（开发版和打包版都可用）
const userDataDir = app.getPath('userData');
const inputDir = path.join(userDataDir, 'data', 'input');
const outputDir = path.join(userDataDir, 'data', 'output');

function sendLog(prefix, msg) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('log-message', `${prefix} ${msg}`);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Step 1: 抓取
ipcMain.handle('run-scraper', async (_e, urls) => {
  const waitForContinue = () =>
    new Promise((resolve) => {
      continueResolve = resolve;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('show-verify');
      }
    });

  try {
    const result = await scraper(
      urls,
      waitForContinue,
      (m) => sendLog('[SCRAPER]', m),
      outputDir
    );
    return result;
  } catch (err) {
    sendLog('[SCRAPER]', `Error: ${err.message}`);
    throw err;
  } finally {
    continueResolve = null;
  }
});

ipcMain.on('continue-scraper', () => {
  if (continueResolve) {
    continueResolve();
    continueResolve = null;
  }
});

// Step 2: 匹配
ipcMain.handle('run-match-from-content', async (_e, payload) => {
  const { csvText, commission } = payload || {};
  if (!csvText || typeof csvText !== 'string') {
    throw new Error('No CSV content received.');
  }

  fs.mkdirSync(inputDir, { recursive: true });
  const partnerFile = path.join(inputDir, 'partner-upload.csv');
  fs.writeFileSync(partnerFile, csvText, 'utf8');

  const allFile = path.join(outputDir, 'all_platforms.csv');
  if (!fs.existsSync(allFile)) {
    throw new Error('all_platforms.csv not found. Please run Step 1 first.');
  }

  try {
    sendLog('[MATCH]', `Partner file: ${partnerFile}`);
    sendLog('[MATCH]', `All platforms file: ${allFile}`);
    const result = await matcher(
      partnerFile,
      allFile,
      parseFloat(commission) || 0,
      (m) => sendLog('[MATCH]', m),
      outputDir
    );
    return result;
  } catch (err) {
    sendLog('[MATCH]', `Error: ${err.message}`);
    throw err;
  }
});

// 打开文件
ipcMain.handle('open-file', async (_e, which) => {
  const map = {
    all: path.join(outputDir, 'all_platforms.csv'),
    matched: path.join(outputDir, 'matched_prices.csv')
  };
  const target = map[which];
  if (!target || !fs.existsSync(target)) {
    throw new Error('File not found.');
  }
  await shell.openPath(target);
  return true;
});

ipcMain.on('log-message', (_e, msg) => sendLog('[APP]', msg));

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
