// 日志显示
window.electronAPI.onLogMessage((msg) => {
  if (msg.startsWith('[SCRAPER]')) {
    const el = document.getElementById('scrape-output');
    el.textContent += msg + '\n';
    el.scrollTop = el.scrollHeight;
  } else if (msg.startsWith('[MATCH]') || msg.startsWith('[APP]')) {
    const el = document.getElementById('output');
    el.textContent += msg + '\n';
    el.scrollTop = el.scrollHeight;
  }
});

// 显示验证提示
window.electronAPI.onShowVerify(() => {
  document.getElementById('verify-section').style.display = 'block';
});

// Step 1: 抓取（防重复锁）
let scraping = false;
document.getElementById('scrape').addEventListener('click', async () => {
  if (scraping) return;
  scraping = true;

  document.getElementById('scrape-output').textContent = '';
  const urls = {
    doordash: document.getElementById('url-doordash').value,
    forkable: document.getElementById('url-forkable').value,
    ezcater: document.getElementById('url-ezcater').value
  };
  try {
    document.getElementById('scrape').disabled = true;
    window.electronAPI.sendLog('Starting menu scrape...');
    const result = await window.electronAPI.runScraper(urls);
    window.electronAPI.sendLog(result.message);
  } catch (err) {
    alert('Scrape failed: ' + err.message);
  } finally {
    document.getElementById('scrape').disabled = false;
    scraping = false;
  }
});

// Step 1: 打开 all_platforms.csv
document.getElementById('open-allplatforms').addEventListener('click', async () => {
  try {
    await window.electronAPI.openFile('all');
  } catch {
    alert('all_platforms.csv not found');
  }
});

// 完成验证
document.getElementById('continue-btn').addEventListener('click', () => {
  window.electronAPI.continueScraper();
  document.getElementById('verify-section').style.display = 'none';
});

// 上传 CSV 后显示提示
document.getElementById('partner').addEventListener('change', () => {
  const statusEl = document.getElementById('upload-status');
  if (document.getElementById('partner').files.length > 0) {
    statusEl.style.display = 'inline';
  } else {
    statusEl.style.display = 'none';
  }
});

// Step 2: 匹配
document.getElementById('run').addEventListener('click', async () => {
  document.getElementById('output').textContent = '';
  const input = document.getElementById('partner');
  const commission = parseFloat(document.getElementById('commission').value) || 0;

  if (!input.files || !input.files.length) {
    alert('Please select Partner CSV.');
    return;
  }

  try {
    document.getElementById('run').disabled = true;
    const file = input.files[0];
    const csvText = await file.text();
    window.electronAPI.sendLog('Starting price match...');
    const result = await window.electronAPI.runMatchFromContent(csvText, commission);
    window.electronAPI.sendLog(result.message || 'Matching complete.');
  } catch (err) {
    alert('Match failed: ' + err.message);
  } finally {
    document.getElementById('run').disabled = false;
  }
});

// 打开 matched_prices.csv
document.getElementById('open-matched').addEventListener('click', async () => {
  try {
    await window.electronAPI.openFile('matched');
  } catch {
    alert('matched_prices.csv not found');
  }
});
