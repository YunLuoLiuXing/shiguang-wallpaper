#!/usr/bin/env node
/**
 * 每日必应壁纸 → 云数据库「每日内容总线」
 * 供 GitHub Actions 定时运行，也可本地 node tools/daily-cloud.js 手动执行。
 * 零第三方依赖：只用 Node 18+ 内置 fetch。
 *
 * 写库通过受控 RPC 函数 upsert_daily_featured：
 * 函数内部校验 wall_id / 日期 / URL 域名 / 文本长度，密钥泄露也无法写入非法数据。
 */

const ENDPOINT = 'https://mp-api.app.workbuddy.host';
const PUBLISHABLE_KEY = 'wbpk_dPlqEj358FyU3JzNDcMxGF_Jmzs1PHR7LISc4eJEN8U28B6oPZutPuX';
const RPC_URL = ENDPOINT + '/.cloud/database/rest/rpc/upsert_daily_featured';
const SOURCES = [
  'https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=zh-CN',
  'https://api.xygeng.cn/bing/?type=json'
];

function shiftDate(raw, delta) {
  const y = +raw.slice(0, 4), m = +raw.slice(4, 6), d = +raw.slice(6, 8);
  const t = new Date(Date.UTC(y, m - 1, d + delta));
  return String(t.getUTCFullYear()) + String(t.getUTCMonth() + 1).padStart(2, '0') + String(t.getUTCDate()).padStart(2, '0');
}
function chinaDateText(raw) {
  const c = shiftDate(raw, +1);
  return c.slice(0, 4) + '.' + c.slice(4, 6) + '.' + c.slice(6, 8);
}
function thumbFromUrlbase(urlbase) {
  let u = urlbase;
  if (u.indexOf('http') === 0) u = u.replace(/^https?:\/\/(cn|www)?\.?bing\.com/, '');
  u = u.replace(/^\/th\?id=/, '');
  if (!/\/\d+x\d+\.jpg$/i.test(u) && !/_UHD\.jpg$/i.test(u)) u += '_1920x1080.jpg';
  return 'https://cn.bing.com/th?id=' + u;
}
/* 下载原图专用：UHD 4K（实测 3840x2160 / 约 3.67MB）。
   注意不能复用 thumb_url 的 1920x1080（仅 335KB），否则详情页标 3.5MB 却只存下 327KB。 */
function rawFromUrlbase(urlbase) {
  let u = urlbase;
  if (u.indexOf('http') === 0) u = u.replace(/^https?:\/\/(cn|www)?\.?bing\.com/, '');
  u = u.replace(/^\/th\?id=/, '').replace(/_?\d+x\d+\.jpg$/i, '').replace(/_UHD\.jpg$/i, '').replace(/\.jpg$/i, '');
  return 'https://cn.bing.com/th?id=' + u + '_UHD.jpg';
}
function cleanCopyright(c) {
  return String(c || '').split('©')[0].replace(/\s+/g, ' ').trim().slice(0, 300);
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
async function fetchJsonOnce(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ShiGuangWallpaper/1.0)' },
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' @ ' + url);
  return await res.json();
}
async function fetchJson(url) {
  return withRetry(() => fetchJsonOnce(url), 3, '数据源 ' + url);
}
async function loadImages() {
  let lastErr;
  for (const url of SOURCES) {
    try {
      const json = await fetchJson(url);
      if (json && Array.isArray(json.images) && json.images.length) {
        return json.images.map(function (im) {
          return {
            wallId: 'bing-' + im.startdate,
            slot: 0,
            title: String(im.title || '').slice(0, 120),
            subtitle: cleanCopyright(im.copyright),
            dateText: chinaDateText(im.startdate),
            thumbUrl: thumbFromUrlbase(im.urlbase),
            rawUrl: rawFromUrlbase(im.urlbase),
            startdate: im.startdate
          };
        }).slice(0, 8);
      }
      if (json && json.data && json.data.urlbase) {
        const d = json.data;
        return [{
          wallId: 'bing-' + d.time, slot: 0,
          title: String(d.title || '').slice(0, 120),
          subtitle: cleanCopyright(d.copyright),
          dateText: chinaDateText(d.time),
          thumbUrl: thumbFromUrlbase(d.urlbase),
          rawUrl: rawFromUrlbase(d.urlbase),
          startdate: d.time
        }];
      }
    } catch (e) { lastErr = e; console.warn('数据源失败：' + url + ' → ' + e.message); }
  }
  throw lastErr || new Error('所有数据源均不可用');
}
async function writeRowOnce(item, slot) {
  const body = {
    p_slot: slot,
    p_wall_id: item.wallId,
    p_title: item.title,
    p_subtitle: item.subtitle,
    p_date_text: item.dateText,
    p_thumb_url: item.thumbUrl,
    p_full_url: item.thumbUrl,
    p_raw_url: item.rawUrl || item.thumbUrl
  };
  const res = await fetch(RPC_URL, {
    method: 'POST',
    headers: {
      'x-wb-webapp-access-key': PUBLISHABLE_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) {
    const text = await res.text().catch(function () { return ''; });
    throw new Error('写入失败 HTTP ' + res.status + ' ' + text.slice(0, 200));
  }
}
async function writeRow(item, slot) {
  return withRetry(() => writeRowOnce(item, slot), 3, '写入第 ' + slot + ' 张');
}
(async function main() {
  try {
    const images = await loadImages();
    let written = 0;
    for (let i = 0; i < images.length; i++) {
      try {
        await writeRow(images[i], i);
        written++;
      } catch (e) {
        console.warn('第 ' + i + ' 张写入失败：' + e.message);
      }
    }
    const first = images[0];
    console.log('写入完成：' + written + '/' + images.length + ' 张；最新 ' + first.dateText + '「' + first.title + '」');
    if (written === 0) throw new Error('没有任何图片写入成功');
  } catch (e) {
    console.error('每日壁纸更新失败：' + e.message);
    process.exit(1);
  }
})();
