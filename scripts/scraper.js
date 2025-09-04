const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require('playwright');

let sendLog = console.log;

// ===== 获取本地 Chrome 路径 =====
function getLocalChromePath() {
  const platform = os.platform();
  const paths = {
    darwin: [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      path.join(os.homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    ],
    win32: [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ],
    linux: [
      '/usr/bin/google-chrome',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium'
    ]
  };
  for (const p of paths[platform] || []) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('❌ Not Found Local Chrome, Please Install Google Chrome');
}

// ===== 通用验证 + 抓取封装 =====
async function verifyAndScrape(page, platform, waitForContinue, selectorToWait, scrapeFn, outputDir) {
  sendLog(`[SCRAPER] Waiting for ${platform} verification...`);
  await waitForContinue(); // 等待人工点击 Continue
  await page.waitForSelector(selectorToWait, { timeout: 60000 });
  await scrapeFn(page, outputDir);
}

module.exports = async function scrapeMenus(urlMap, waitForContinue, logFn, outputDir) {
  if (typeof logFn === 'function') sendLog = logFn;
  fs.mkdirSync(outputDir, { recursive: true });

  sendLog('🔍 Detected Local Chrome Path...');
  const chromePath = getLocalChromePath();
  sendLog(`✅ Chrome Path: ${chromePath}`);

  const userDataPath = path.join(os.tmpdir(), `match-platform-${Date.now()}`);
  sendLog('🚀 Launching...');
  const browser = await chromium.launchPersistentContext(userDataPath, {
    headless: false,
    executablePath: chromePath,
    args: ['--disable-blink-features=AutomationControlled', '--no-sandbox'],
    viewport: { width: 1280, height: 800 }
  });

  const pages = browser.pages();
  if (pages.length > 0) await pages[0].close();

  for (const [platform, url] of Object.entries(urlMap)) {
    if (!url) continue;
    sendLog(`[SCRAPER] Navigating to ${platform}: ${url}`);
    const page = await browser.newPage();
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });

    if (platform === 'doordash') {
      await verifyAndScrape(page, 'DoorDash', waitForContinue, 'div[aria-label]', runDoorDash, outputDir);
    } else if (platform === 'forkable') {
      await verifyAndScrape(page, 'Forkable', waitForContinue, '.menu-items-holder .menu-item-details', runForkable, outputDir);
    } else if (platform === 'ezcater') {
  sendLog('[SCRAPER] Waiting for EzCater verification...');
  await waitForContinue(); // 等人工点击 Continue
  sendLog('[SCRAPER] Verification passed, waiting for menu...');
  await page.waitForTimeout(2000); // 缓冲 2 秒
  await page.waitForSelector('div[class*="flex-1"][class*="flex-col"][class*="justify-start"]', { timeout: 60000 });
  sendLog('[SCRAPER] Menu detected, starting scrape...');
  await runEzCater(page, outputDir);
}

    await page.close();
  }

  await browser.close();

  const mergedPath = path.join(outputDir, 'all_platforms.csv');
  sendLog('📑 Integrate CSV File...');
  await mergeCSVs(
    [
      path.join(outputDir, 'doordash.csv'),
      path.join(outputDir, 'forkable.csv'),
      path.join(outputDir, 'ezcater.csv')
    ],
    mergedPath
  );

  sendLog(`✅ Collect Completed: ${mergedPath}`);
  return { message: `✅ Scraping complete. File saved at: ${mergedPath}`, file: mergedPath };
};

// ===== 公共导出 CSV 工具 =====
async function exportCSV(data, headers, filename, outputDir) {
  const csvRows = [
    headers.join(','),
    ...data.map(row => headers.map(h => {
      const key = h.toLowerCase();
      const val = row[key] || '';
      return `"${String(val).replace(/"/g, '""')}"`;
    }).join(','))
  ];
  fs.writeFileSync(path.join(outputDir, filename), csvRows.join('\n'), 'utf8');
  sendLog(`📦 Saved ${data.length} rows -> ${filename}`);
}

// ===== 三个平台抓取逻辑 =====
async function runDoorDash(page, outputDir) {
  function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
  const collected = new Map();
  let lastTotal = 0, stableCount = 0, maxStableCount = 5, scrollCount = 0, maxScrolls = 50;

  while (stableCount < maxStableCount && scrollCount < maxScrolls) {
    scrollCount++;
    await page.evaluate(() => window.scrollBy(0, 400));
    await sleep(800);
    const items = await page.evaluate(() => {
      function getDescription(el) {
        let ancestor = el;
        for (let i = 0; i < 5; i++) {
          ancestor = ancestor.parentElement;
          if (!ancestor) break;
          const descSpan = ancestor.querySelector('span[data-telemetry-id="storeMenuItem.subtitle"]');
          if (descSpan && descSpan.textContent.trim().length > 5) return descSpan.textContent.trim();
        }
        return '';
      }
      return Array.from(document.querySelectorAll('div[aria-label]'))
        .filter(el => {
          const label = el.getAttribute('aria-label');
          return label && label.includes('$');
        })
        .map(el => {
          let label = el.getAttribute('aria-label').trim();
          if (!label.startsWith('*')) label = `*${label}`;
          const text = label.slice(1);
          const lastSpace = text.lastIndexOf(' ');
          if (lastSpace === -1) return null;
          const product = text.slice(0, lastSpace).trim();
          const price = text.slice(lastSpace + 1).trim();
          const description = getDescription(el);
          return { product, price, description };
        })
        .filter(Boolean);
    });
    for (const item of items) {
      const key = `${item.product}__${item.price}`;
      if (!collected.has(key)) collected.set(key, item);
    }
    if (collected.size === lastTotal) stableCount++;
    else { lastTotal = collected.size; stableCount = 0; }
  }
  await exportCSV(Array.from(collected.values()), ['Product', 'Price', 'Description'], 'doordash.csv', outputDir);
}

async function runForkable(page, outputDir) {
  const data = await page.evaluate(() => {
    const items = document.querySelectorAll('.menu-items-holder .menu-item-details');
    return Array.from(items).map(card => {
      const product = card.querySelector('.menu-item-description strong')?.innerText.trim() || '';
      const description = card.querySelector('.menu-item-description p')?.innerText.trim() || '';
      const price = card.querySelector('.menu-item-price')?.innerText.trim() || '';
      return { product, price, description };
    });
  });
  await exportCSV(data, ['Product', 'Price', 'Description'], 'forkable.csv', outputDir);
}

async function runEzCater(page, outputDir) {
  const data = await page.evaluate(() => {
    const ITEM_SELECTOR = 'div[class*="flex-1"][class*="flex-col"][class*="justify-start"]';
    return [...document.querySelectorAll(ITEM_SELECTOR)].map(card => {
      const product   = card.querySelector('h3,h2,div[class*="ez-"]')?.innerText.trim() || '';
      const desc   = card.querySelector('.line-clamp-2,[class*="desc"]')?.innerText.trim() || '';
      const price  = card.querySelector('.text-base.font-bold.text-black-olive,[class*="price"]')?.innerText.trim() || '';
      const serves = card.querySelector('[data-testid="highlights-subtitles"] span,[class*="serve"]')?.innerText.trim() || '';
      return { product, desc, price, serves };
    });
  });

  await exportCSV(data, ['Product', 'Description', 'Price', 'Serves'], 'ezcater.csv', outputDir);
}

// ===== 合并 CSV =====
async function mergeCSVs(filePaths, mergedFile) {
  const mergedRows = [];
  const headers = ['Platform', 'Product', 'Price', 'Description', 'Serves'];
  mergedRows.push(headers.join(','));

  for (const filePath of filePaths) {
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).filter(Boolean);
    if (content.length < 2) continue;

    const fileHeaders = content[0].split(',').map(h => h.replace(/^"|"$/g, ''));
    const platformName = path.basename(filePath, '.csv');

    for (let i = 1; i < content.length; i++) {
      const rowVals = content[i].split(',').map(v => v.replace(/^"|"$/g, ''));
      const rowObj = {};
      fileHeaders.forEach((h, idx) => {
        rowObj[h] = rowVals[idx] || '';
      });

      mergedRows.push(
        `"${platformName}",` +
        `"${rowObj['Product'] || ''}",` +
        `"${rowObj['Price'] || ''}",` +
        `"${rowObj['Description'] || ''}",` +
        `"${rowObj['Serves'] || ''}"`
      );
    }
  }

  fs.mkdirSync(path.dirname(mergedFile), { recursive: true });
  if (mergedRows.length > 1) {
    fs.writeFileSync(mergedFile, mergedRows.join('\n'), 'utf8');
    sendLog(`📑 Integrated file: ${mergedFile}`);
  } else {
    sendLog('⚠️ No Available CSV Data');
  }
}
