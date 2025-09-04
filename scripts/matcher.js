const fs = require('fs');
const path = require('path');

let sendLog = console.log;

module.exports = function matchPartnerWithPlatforms(partnerFile, allFile, commissionRate, logFn, outputDir) {
  if (typeof logFn === 'function') sendLog = logFn;
  fs.mkdirSync(outputDir, { recursive: true });

  sendLog(`Reading partner file: ${partnerFile}`);
  sendLog(`Reading all platforms file: ${allFile}`);

  // ---------- 基础工具 ----------
  function splitCSVLine(line) {
    const result = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
        else inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        result.push(cur); cur = '';
      } else {
        cur += ch;
      }
    }
    result.push(cur);
    return result;
  }
  function unquote(s) {
    if (s == null) return '';
    let t = String(s).trim();
    if (t.startsWith('"') && t.endsWith('"')) t = t.slice(1, -1);
    return t;
  }
  function normalizeName(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, '');
  }
  function tokenize(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[^a-z0-9\u4e00-\u9fa5 ]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
  }
  function isTokenSubset(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || b.length === 0) return false;
    const setB = new Set(b);
    return a.every(t => setB.has(t));
  }
  function tokenOverlapRatio(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || b.length === 0) return 0;
    const setA = new Set(a), setB = new Set(b);
    let inter = 0;
    setA.forEach(t => { if (setB.has(t)) inter++; });
    return inter / Math.min(setA.size, setB.size);
  }
  function levenshtein(a, b) {
    const dp = Array(b.length + 1).fill(null).map(() => Array(a.length + 1).fill(null));
    for (let i = 0; i <= a.length; i++) dp[0][i] = i;
    for (let j = 0; j <= b.length; j++) dp[j][0] = j;
    for (let j = 1; j <= b.length; j++) {
      for (let i = 1; i <= a.length; i++) {
        if (a[i - 1] === b[j - 1]) dp[j][i] = dp[j - 1][i - 1];
        else dp[j][i] = Math.min(
          dp[j - 1][i - 1] + 1,
          dp[j][i - 1] + 1,
          dp[j - 1][i] + 1
        );
      }
    }
    return dp[b.length][a.length];
  }
  function similarity85(a, b) {
    const A = normalizeName(a);
    const B = normalizeName(b);
    if (!A || !B) return 0;
    const maxLen = Math.max(A.length, B.length) || 1;
    return 1 - (levenshtein(A, B) / maxLen);
  }
  function toNumber(str) {
    if (!str) return NaN;
    return parseFloat(String(str).replace(/[^0-9.\-]/g, ''));
  }

  // ---------- CSV ----------
  function readCSV(filePath) {
    if (!fs.existsSync(filePath)) {
      sendLog(`❌ File not found: ${filePath}`);
      return { headers: [], rows: [] };
    }
    const content = fs.readFileSync(filePath, 'utf8').trim();
    if (!content) {
      sendLog(`❌ File is empty: ${filePath}`);
      return { headers: [], rows: [] };
    }
    const lines = content.split(/\r?\n/).filter(line => line.trim() !== '');
    const headers = splitCSVLine(lines[0]).map(unquote);
    const rows = lines.slice(1).map(line => splitCSVLine(line).map(unquote));
    return { headers, rows };
  }
  function writeCSV(filePath, rows) {
    const safe = rows.map(row =>
      row.map(cell => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')
    ).join('\n');
    fs.writeFileSync(filePath, safe, 'utf8');
  }
  function findHeaderIndexInsensitive(headers, target) {
    const lower = headers.map(h => String(h || '').trim().toLowerCase());
    return lower.indexOf(target.toLowerCase());
  }

  // ---------- 匹配逻辑 ----------
  const { headers: pHeaders, rows: pRows } = readCSV(partnerFile);
  const pNameIdx = findHeaderIndexInsensitive(pHeaders, 'product') >= 0
    ? findHeaderIndexInsensitive(pHeaders, 'product')
    : findHeaderIndexInsensitive(pHeaders, 'product name');
  const pPriceIdx = findHeaderIndexInsensitive(pHeaders, 'partner price');

  const partnerData = pRows
    .map(cols => {
      const name = cols[pNameIdx] || '';
      const price = pPriceIdx >= 0 ? (cols[pPriceIdx] || '') : '';
      return {
        rawProduct: name.trim(),
        partnerPrice: price.trim(),
        tokens: tokenize(name),
        normName: normalizeName(name)
      };
    })
    .filter(p => p.rawProduct);

  sendLog(`Partner file has ${partnerData.length} products.`);

  const { headers: aHeaders, rows: aRows } = readCSV(allFile);
  const idxPlatform = findHeaderIndexInsensitive(aHeaders, 'platform');
  const idxProduct = findHeaderIndexInsensitive(aHeaders, 'product');
  const idxPrice = findHeaderIndexInsensitive(aHeaders, 'price');

  const platforms = {};
  aRows.forEach(cols => {
    const platformName = (cols[idxPlatform] || '').toLowerCase().trim();
    const product = (cols[idxProduct] || '').trim();
    const priceStr = (cols[idxPrice] || '').trim();
    if (!platformName || !product) return;
    if (!platforms[platformName]) platforms[platformName] = [];
    platforms[platformName].push({
      name: product,
      tokens: tokenize(product),
      normName: normalizeName(product),
      priceStr
    });
  });

  sendLog(`All platforms loaded: ${Object.keys(platforms).join(', ')}`);

  const output = [[
    'Product name', 'Partner price', 'Cost price',
    'Doordash name', 'Doordash price',
    'Forkable name', 'Forkable price',
    'Ezcater name', 'Ezcater price'
  ]];

  partnerData.forEach(p => {
    const keys = ['doordash', 'forkable', 'ezcater'];
    const matchesByPlatform = {};

    keys.forEach(k => {
      const items = platforms[k] || [];
      const seen = new Set();
      const matched = [];

      // 条件1：完全相等（命中一个就结束）
      for (const it of items) {
        if (it.normName && p.normName && it.normName === p.normName) {
          matched.push(it);
          break;
        }
      }

      // 条件4：相似度 ≥ 0.85（命中一个就结束）
      if (matched.length === 0) {
        for (const it of items) {
          if (similarity85(it.normName, p.normName) >= 0.85) {
            matched.push(it);
            break;
          }
        }
      }

      // 条件2 / 条件3：token 子集（收集所有）
      if (matched.length === 0) {
        for (const it of items) {
          if (
            isTokenSubset(p.tokens, it.tokens) ||
            isTokenSubset(it.tokens, p.tokens)
          ) {
            const sig = `${it.name}||${it.priceStr}`;
            if (!seen.has(sig)) {
              seen.add(sig);
              matched.push(it);
            }
          }
        }
      }

      // 条件5：token 重叠比例 ≥ 0.66（收集所有）
      if (matched.length === 0) {
        for (const it of items) {
          if (tokenOverlapRatio(p.tokens, it.tokens) >= 0.66) {
            const sig = `${it.name}||${it.priceStr}`;
            if (!seen.has(sig)) {
              seen.add(sig);
              matched.push(it);
            }
          }
        }
      }

      matchesByPlatform[k] = matched;
    });

    // 输出行
    const maxRows = Math.max(
      matchesByPlatform['doordash'].length || 0,
      matchesByPlatform['forkable'].length || 0,
      matchesByPlatform['ezcater'].length || 0
    );

    if (maxRows === 0) {
      const costPrice = p.partnerPrice
        ? (toNumber(p.partnerPrice) * (1 - commissionRate)).toFixed(2)
        : '';
      output.push([
        p.rawProduct,
        p.partnerPrice.replace(/\$/g, ''),
        costPrice,
        '', '', '', '', '', ''
      ]);
    } else {
      for (let i = 0; i < maxRows; i++) {
        const dd = matchesByPlatform['doordash'][i];
        const fk = matchesByPlatform['forkable'][i];
        const ez = matchesByPlatform['ezcater'][i];
        const costPrice = (i === 0 && p.partnerPrice)
          ? (toNumber(p.partnerPrice) * (1 - commissionRate)).toFixed(2)
          : '';

        const cleanPartnerPrice = i === 0 ? (p.partnerPrice || '').replace(/\$/g, '') : '';
        const cleanCostPrice    = costPrice;
        const cleanDdPrice      = dd ? (dd.priceStr || '').replace(/\$/g, '') : '';
        const cleanFkPrice      = fk ? (fk.priceStr || '').replace(/\$/g, '') : '';
        const cleanEzPrice      = ez ? (ez.priceStr || '').replace(/\$/g, '') : '';

        const row = [
          i === 0 ? p.rawProduct : '',
          cleanPartnerPrice,
          cleanCostPrice,
          dd ? dd.name : '', cleanDdPrice,
          fk ? fk.name : '', cleanFkPrice,
          ez ? ez.name : '', cleanEzPrice
        ];
        if (row.some(cell => cell !== '')) output.push(row);
      }
    }
  });

  // 输出文件路径改为可写目录
  const outputFile = path.join(outputDir, 'matched_prices.csv');
  writeCSV(outputFile, output);

  sendLog(`✅ Finish Match: ${outputFile}`);
  return { message: `✅ Finish Match: ${outputFile}`, file: outputFile };
};
