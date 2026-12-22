#!/usr/bin/env node
/**
 * 手机板块壁纸 → 云数据库「云端内容总线」
 * 供 GitHub Actions 定时运行，也可本地 node tools/sites-cloud.js 手动执行。
 * 零第三方依赖：只用 Node 18+ 内置 fetch。
 *
 * 链路：抓壁纸湖 / 壁纸汇公开页面 → 解析图片直链 → 过滤广告/动漫 →
 *       取 600 张（壁纸湖 580 + 壁纸汇 20）→ 分批写 sites_featured。
 * 小程序匿名读该表，不再使用任何内置快照图。
 */

const ENDPOINT = 'https://mp-api.app.workbuddy.host';
const PUBLISHABLE_KEY = 'wbpk_dPlqEj358FyU3JzNDcMxGF_Jmzs1PHR7LISc4eJEN8U28B6oPZutPuX';
const RPC_URL = ENDPOINT + '/.cloud/database/rest/rpc/upsert_sites_featured';
const ZHI_URL = 'https://bizihu.com/MORE.html';
const HUI_URL = 'https://www.bizhihui.com/';
const ZHI_TAKE = 1200;
const HUI_TAKE = 20;
const BATCH_SIZE = 100;

const ANIME_KEYWORDS = [
  '动漫', '少女', '女孩', '美少女', '二次元', '虚拟主播', '萝莉',
  '绝区零', '鸣潮', '原神', '崩坏', 'overlord', '骨傲天', 'hololive',
  '女仆装', '长筒袜', '猫娘', '狐娘'
];
const BAD_HASHES = [
  'c09f0bc45b3f1d09bb053c266874af06',
  'afda5063b78e0864af43c9ebb7a2f8f8',
  '0f335f2676f4e3bd9bb3845f91819d33',
  '9c235aecd0eb70340a5d8d9e7b13f1e5',
  'b92fa7adf81195c8d65e6239c0fd7419',
  '672aaca1101fe06f3c243f310cd87f5c'
];

function decode(text) {
  return String(text || '')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s*\d*K\s*壁纸\s*$/i, '').trim();
}
function hash(text) {
  let v = 5381;
  for (let i = 0; i < String(text).length; i++) v = ((v * 33) ^ String(text).charCodeAt(i)) >>> 0;
  return ('00000000' + v.toString(16)).slice(-8);
}
function isAnime(title) {
  const t = String(title || '').toLowerCase();
  return ANIME_KEYWORDS.some(k => t.indexOf(k) >= 0);
}
function shuffle(list, seed) {
  let s = (seed >>> 0) || 1;
  function rnd() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}
/* GitHub Actions runner 偶发 DNS/TLS 抖动：单次失败重试 3 次（递增退避），避免整轮任务失败 */
async function withRetry(fn, times, label) {
  let last;
  for (let i = 0; i < times; i++) {
    try { return await fn(); }
    catch (e) {
      last = e;
      if (i < times - 1) {
        console.warn(label + '失败，' + (i + 1) + '/' + times + ' 重试：' + e.message);
        await new Promise(r => setTimeout(r, 3000 * (i + 1)));
      }
    }
  }
  throw last;
}
async function getTextOnce(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ShiGuangWallpaper/1.0)' },
    signal: AbortSignal.timeout(25000)
  });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' @ ' + url);
  return await res.text();
}
async function getText(url) {
  return withRetry(() => getTextOnce(url), 3, '抓取 ' + url);
}
function parseZhi(html) {
  const re = /data-original=["']([^"']+)["']/gi;
  const seen = Object.create(null);
  const out = [];
  let m;
  while ((m = re.exec(String(html || ''))) !== null) {
    const url = m[1];
    if (!/^https?:\/\//i.test(url) || url === '{link}' || seen[url]) continue;
    if (BAD_HASHES.some(h => url.indexOf(h) >= 0)) continue;
    seen[url] = 1;
    out.push({ thumb: url, raw: url, site: '壁纸湖', title: '壁纸湖 · 唯美精选', link: ZHI_URL });
  }
  return out;
}
function parseHui(html) {
  const re = /<a[^>]*href=["']([^"']+)["'][^>]*>\s*<img[^>]*src=["']([^"']*?-pcthumbs)["'][^>]*alt=["']([^"']*)["']/gi;
  const seen = Object.create(null);
  const out = [];
  let m;
  while ((m = re.exec(String(html || ''))) !== null) {
    const link = m[1], thumb = m[2], raw = String(thumb).replace(/-pcthumbs$/, '');
    if (seen[thumb]) continue;
    const title = decode(m[3]);
    if (isAnime(title)) continue;
    seen[thumb] = 1;
    out.push({ thumb, raw, site: '壁纸汇', title: title || '壁纸汇 · 精选壁纸', link });
  }
  return out;
}
function toRow(entry, slot, batch) {
  return {
    id: hash(entry.thumb),
    slot: slot,
    site: entry.site,
    title: String(entry.title || '').slice(0, 120),
    subtitle: entry.site + ' · 网络壁纸',
    thumb_url: entry.thumb,
    raw_url: entry.raw,
    link_url: String(entry.link || '').slice(0, 300),
    batch: batch
  };
}
async function writeBatchOnce(items, batch) {
  const res = await fetch(RPC_URL, {
    method: 'POST',
    headers: { 'x-wb-webapp-access-key': PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_items: items, p_batch: batch }),
    signal: AbortSignal.timeout(30000)
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error('写入失败 HTTP ' + res.status + ' ' + text.slice(0, 200));
  }
  return await res.json().catch(() => null);
}
async function writeBatch(items, batch) {
  return withRetry(() => writeBatchOnce(items, batch), 3, '写入批次 ' + batch);
}
/* 批次精确到分钟：同一小时重复运行也会整批替换，避免云表累积旧行 */
function chinaBatchStamp() {
  const t = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const p = n => String(n).padStart(2, '0');
  return String(t.getUTCFullYear()) + p(t.getUTCMonth() + 1) + p(t.getUTCDate())
    + p(t.getUTCHours()) + p(t.getUTCMinutes());
}
(async function main() {
  try {
    const [zhiHtml, huiHtml] = await Promise.all([
      getText(ZHI_URL).catch(e => { console.warn('壁纸湖抓取失败：' + e.message); return ''; }),
      getText(HUI_URL).catch(e => { console.warn('壁纸汇抓取失败：' + e.message); return ''; })
    ]);
    if (!zhiHtml && !huiHtml) throw new Error('两个壁纸站均抓取失败');

    const seed = Date.now();
    const zhi = shuffle(parseZhi(zhiHtml), seed).slice(0, ZHI_TAKE);
    const hui = shuffle(parseHui(huiHtml), (seed ^ 0x9e3779b9) >>> 0).slice(0, HUI_TAKE);
    const batch = chinaBatchStamp();
    /* 3:1 交叉：壁纸湖 3 张 + 壁纸汇 1 张，与小程序展示顺序一致 */
    const rows = [];
    let zi = 0, hi = 0, turn = 0;
    while (zi < zhi.length || hi < hui.length) {
      const useHui = (turn % 4) === 3;
      let e = null;
      if (useHui) { if (hi < hui.length) e = hui[hi++]; else if (zi < zhi.length) e = zhi[zi++]; }
      else { if (zi < zhi.length) e = zhi[zi++]; else if (hi < hui.length) e = hui[hi++]; }
      if (e) rows.push(toRow(e, rows.length, batch));
      turn++;
    }
    if (rows.length < 20) throw new Error('有效图片不足 20 张，拒绝覆盖云端数据');

    let written = 0;
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const part = rows.slice(i, i + BATCH_SIZE);
      await writeBatch(part, batch);
      written += part.length;
    }
    console.log('写入完成：批次 ' + batch + '，' + written + ' 张（壁纸湖 ' + zhi.length + ' + 壁纸汇 ' + hui.length + '）');
  } catch (e) {
    console.error('手机壁纸云端更新失败：' + e.message);
    process.exit(1);
  }
})();
