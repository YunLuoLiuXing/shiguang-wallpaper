/* 高清壁纸数据层（小程序版）：必应官方图源 + 运行时实时拉取。
 * - 每日壁纸：raw = th?id=KEY_UHD.jpg（实测 3840x2160 / 3.3MB，真 4K）
 * - 主题板块：raw = cn.bing.com/th?id=KEY&rs=2&c=1（实测 3840x2160 / 0.84MB 原图）
 * 策略：运行时优先拉必应实时数据（今日推荐 / 分类胶囊 / 分类轮播图），
 *       任何一环失败静默降级到构建期快照，保证永远有内容。
 * 对外接口与字段结构与原版完全一致，界面/交互零改动。 */
const DAILY = require('./bing-snapshot');
const SPOTLIGHT = require('./spotlight-snapshot');
const { CATEGORIES } = require('./categories');
const META = require('./image-meta');
/* 内嵌 base64 图片数据不随公开仓库分发（版权原因）。缺失时降级为纯实时拉取，
 * 不影响编译与运行。需要离线兜底时，用 tools/refresh-daily-live.py 自行生成。 */
let LOCAL = { WALLPAPERS: {}, COVERS: {} };
try {
  LOCAL = require('./local-images') || LOCAL;
} catch (error) {
  LOCAL = { WALLPAPERS: {}, COVERS: {} };
}

const BING_DAILY_API = 'https://www.bing.com/HPImageArchive.aspx';
const BING_MIRROR = 'https://api.xygeng.cn/bing/?type=json';
const SPOTLIGHT_BASE = 'https://cn.bing.com/spotlight';
const CACHE_TTL = 10 * 60 * 1000;

/* 运行时缓存：实时数据与快照合并结果 */
let _liveDaily = null;
let _liveDailyAt = 0;
let _liveCats = null;
let _liveCatsAt = 0;
const _liveSpot = Object.create(null);

/* 下载原图的真实像素尺寸与文件大小（构建期抓取，见 tools/build-image-meta.py） */
function metaFields(key) {
  const m = (key && META[key]) || null;
  return m ? { w: m.w, h: m.h, bytes: m.b } : {};
}

/* 运行环境识别：真机/逻辑层没有 window、document；WorkBuddy 预览卡跑在 H5 里，两者都有。 */
function isPreviewEnv() {
  try {
    return typeof window !== 'undefined' && typeof document !== 'undefined';
  } catch (error) {
    return false;
  }
}

function hash8(text) {
  let value = 5381;
  for (let i = 0; i < text.length; i += 1) value = ((value * 33) ^ text.charCodeAt(i)) >>> 0;
  return ('00000000' + value.toString(16)).slice(-8);
}

function formatDate(v) {
  if (!/^\d{8}$/.test(v || '')) return '';
  return v.slice(0, 4) + '.' + v.slice(4, 6) + '.' + v.slice(6, 8);
}

/* 8 位日期加减天数，返回 8 位字符串（用本地 Date，避开字符串 UTC 解析偏差） */
function shiftDate(v, days) {
  if (!/^\d{8}$/.test(v || '')) return '';
  const y = parseInt(v.slice(0, 4), 10);
  const m = parseInt(v.slice(4, 6), 10) - 1;
  const d = parseInt(v.slice(6, 8), 10);
  const dt = new Date(y, m, d + days);
  const yy = '' + dt.getFullYear();
  const mm = ('0' + (dt.getMonth() + 1)).slice(-2);
  const dd = ('0' + dt.getDate()).slice(-2);
  return yy + mm + dd;
}

/* 必应日期口径统一：
 * 必应官方 HPImageArchive 的 startdate 是美区（太平洋时区）日期，比中国区当日实际展示晚一天；
 * xygeng 镜像的 time 已是中国日期。
 * rawIsChina=true 表示原始值已是中国日期（镜像）；false 表示为美区标注（官方/快照）。
 * 产出：dateText=中国区展示日期，dateOriginal=必应官网标注日期，dateNote=原因说明。 */
function dateInfo(raw, rawIsChina) {
  if (!/^\d{8}$/.test(raw || '')) return {};
  const china = rawIsChina ? raw : shiftDate(raw, 1);
  const bing = rawIsChina ? shiftDate(raw, -1) : raw;
  return {
    dateText: formatDate(china),
    dateOriginal: formatDate(bing),
    dateNote: '必应官网标注 ' + formatDate(bing) + '，因中美时区差异，中国区当日实际展示为 ' + formatDate(china)
  };
}

/* ---------------- 统一网络请求：小程序 wx.request / H5 原生 fetch ----------------
 * 真机：wx.request 走合法域名（需在后台配置），无 CORS 概念。
 * 预览卡：WorkBuddy 预览器拦截 wx.request 外链，但不拦浏览器原生 fetch；
 *         因此预览环境强制走原生 fetch + CORS 友好数据源（xygeng 镜像），
 *         实测该镜像对预览卡真实 Origin 返回 Access-Control-Allow-Origin。
 * 任何失败都由上层静默降级到快照，绝不弹拦截提示。 */
function request(url, timeout, asText) {
  return new Promise(function (resolve, reject) {
    // 真机小程序逻辑层：wx.request（预览环境即使有 wx 也不用，避开拦截）
    if (!isPreviewEnv() && (typeof wx !== 'undefined') && wx && typeof wx.request === 'function') {
      wx.request({
        url: url,
        method: 'GET',
        timeout: timeout || 8000,
        dataType: asText ? 'text' : 'json',
        success: function (res) {
          if (res && res.statusCode === 200 && res.data != null) resolve(res.data);
          else reject(new Error('HTTP ' + (res && res.statusCode)));
        },
        fail: reject
      });
      return;
    }
    // 预览卡 / 非 wx 环境：浏览器原生 fetch（不受 wx.request 拦截）
    if (typeof fetch === 'function') {
      const ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      const timer = ctl ? setTimeout(function () { ctl.abort(); }, timeout || 8000) : null;
      fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return asText ? r.text() : r.json();
        })
        .then(function (data) { if (timer) clearTimeout(timer); resolve(data); })
        .catch(function (error) { if (timer) clearTimeout(timer); reject(error); });
      return;
    }
    reject(new Error('no network api'));
  });
}

/* 预览卡专用：把外链图片 fetch 成 base64（因为预览器拦截 <image> 外链，只有 base64 能显示）。
 * 实测必应图片直链对预览卡 Origin 返回 CORS 头，FileReader 转 dataURL 可用。 */
function imageAsBase64(url, timeout) {
  return new Promise(function (resolve, reject) {
    if (typeof fetch !== 'function' || typeof FileReader === 'undefined') { reject(new Error('no fetch/FileReader')); return; }
    const ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = ctl ? setTimeout(function () { ctl.abort(); }, timeout || 10000) : null;
    fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.blob();
      })
      .then(function (blob) {
        return new Promise(function (res, rej) {
          const fr = new FileReader();
          fr.onload = function () { res(String(fr.result || '')); };
          fr.onerror = rej;
          fr.readAsDataURL(blob);
        });
      })
      .then(function (dataUrl) { if (timer) clearTimeout(timer); resolve(dataUrl); })
      .catch(function (error) { if (timer) clearTimeout(timer); reject(error); });
  });
}

/* 只有 CORS 友好的镜像才适合在预览卡 fetch；必应官方接口/spotlight 页面无 CORS，
 * 预览卡浏览器一律拿到 Failed to fetch，自动降级镜像/快照。 */
function mirrorOnlyInPreview(previewUrl, nativeUrl) {
  return isPreviewEnv() ? previewUrl : nativeUrl;
}

/* 必应部分页面按 UTF-8 解码更稳；还原 HTML 实体 */
function decodeEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-fA-F]+);/g, function (m, hex) { return String.fromCodePoint(parseInt(hex, 16)); })
    .replace(/&#(\d+);/g, function (m, dec) { return String.fromCodePoint(parseInt(dec, 10)); })
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function repairMojibake(text) {
  const value = String(text || '');
  if (!/[äåæçèÃÂÐÑ]/.test(value)) return value;
  try {
    // 小程序无 Buffer：用 UTF-8 解码的替代方案仅在浏览器环境尝试，失败保留原文
    if (typeof TextDecoder !== 'undefined' && typeof Uint8Array !== 'undefined') {
      const bytes = new Uint8Array(value.length);
      for (let i = 0; i < value.length; i += 1) bytes[i] = value.charCodeAt(i) & 0xff;
      const fixed = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (fixed && /[\u4e00-\u9fff]/.test(fixed)) return fixed;
    }
  } catch (error) { /* 保留原文 */ }
  return value;
}

/* 把缩略图替换为内嵌 base64（只在 thumb 一份，绝不复制到 raw/full/origin，避免 setData 膨胀） */
function localizeItem(item) {
  if (!item) return item;
  const pic = item.id && LOCAL.WALLPAPERS && LOCAL.WALLPAPERS[item.id];
  if (!pic) return item;
  return Object.assign({}, item, { thumb: pic, _local: true });
}

function bingImage(base, size) {
  return 'https://www.bing.com/th?id=' + base + '_' + size + '.jpg';
}

/* 每日壁纸：必应官方图，raw 为 UHD 4K 原图 */
function fromDaily(rec, rawIsChina) {
  if (!rec || !rec.urlbase) return null;
  const key = String(rec.urlbase).replace(/^\/th\?id=/, '');
  const copyright = rec.copyright || '';
  const place = copyright.replace(/\s*[（(].*?[)）]\s*$/, '').trim();
  return Object.assign({
    id: 'bing-' + hash8(key),
    title: rec.title || '必应每日一图',
    subtitle: place || '必应每日一图',
    copyright: copyright,
    date: rec.date || '',
    dateText: formatDate(rec.date),
    thumb: bingImage(key, '480x800'),
    thumbRaw: 'https://www.bing.com/th?id=' + key + '_1920x1080.jpg&w=480&rs=1',
    raw: bingImage(key, 'UHD'),          // 下载：3840x2160 真 4K
    full: bingImage(key, '1080x1920'),
    origin: bingImage(key, '1920x1080'), // 全屏预览
    source: 'bing',
    link: rec.link || 'https://www.bing.com/',
    _urlbase: key,
    _kind: 'daily'
  }, dateInfo(rec.date, rawIsChina), metaFields(key));
}

/* 主题板块图片：必应 Spotlight 原图 */
function spotItem(cat, title, p) {
  if (!p) return null;
  const key = String(p).replace(/^\/th\?id=/, '');
  return Object.assign({
    id: 'spot-' + hash8(key),
    title: title || cat.name,
    subtitle: cat.name + ' · 必应精选',
    copyright: cat.name + ' · 必应 Spotlight (' + (cat.desc || '壁纸') + ')',
    date: '',
    dateText: '',
    thumb: 'https://www.bing.com/th?id=' + key + '&w=480&h=800&rs=1&c=1',
    thumbRaw: 'https://www.bing.com/th?id=' + key + '&w=480&rs=1',
    raw: 'https://cn.bing.com/th?id=' + key + '&rs=2&c=1&qlt=100',   // 最高码率原图（4K 约 3.4MB）
    full: 'https://www.bing.com/th?id=' + key + '&w=1080&h=1920&rs=1&c=1',
    origin: 'https://cn.bing.com/th?id=' + key + '&rs=2&c=1',
    source: 'spot',
    link: 'https://cn.bing.com/spotlight?q=' + encodeURIComponent(cat.name),
    _urlbase: key,
    _catName: cat.name,
    _kind: 'spot'
  }, metaFields(key));
}

function snapshot() {
  // 快照来自必应官方 API（美区日期口径），第二参数固定 false；
  // 不能用 map(fromDaily)，否则 index 会被当作 rawIsChina 误传。
  return DAILY.map(function (d) { return fromDaily(d, false); }).filter(Boolean).map(localizeItem);
}

/* 合并去重、按日期倒序（保留接口） */
function merge() {
  const seen = Object.create(null), result = [];
  for (let i = 0; i < arguments.length; i += 1) {
    (arguments[i] || []).forEach(function (item) {
      if (item && !seen[item.id]) { seen[item.id] = 1; result.push(item); }
    });
  }
  return result.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
}

/* ---------------- 实时：每日壁纸（官方接口 + 公开镜像双通道） ---------------- */
function normalizeOfficial(image) {
  return fromDaily({
    urlbase: image.urlbase, title: image.title,
    copyright: image.copyright, date: image.startdate, link: image.copyrightlink
  });
}
function normalizeMirror(data) {
  const item = data && data.data;
  if (!item || !item.urlbase) return null;
  return fromDaily({
    urlbase: item.urlbase, title: item.title,
    copyright: item.copyright, date: item.time, link: 'https://www.bing.com/'
  }, true); // xygeng 镜像的 time 已是中国日期口径
}

async function dailyLive(count) {
  const n = count || 8;
  const preview = isPreviewEnv();
  /* 预览卡：只走 CORS 友好的 xygeng 镜像（官方接口无 CORS，浏览器必失败）；
     真机：官方接口 + 镜像双通道去重。 */
  const urls = preview
    ? [BING_MIRROR]
    : [BING_DAILY_API + '?format=js&idx=0&n=' + n + '&mkt=zh-CN', BING_MIRROR];
  const results = await Promise.allSettled(urls.map(function (u) { return request(u, 9000, false); }));
  const ok = function (r) { return r && r.status === 'fulfilled' ? r.value : null; };
  let live = [];
  if (!preview) {
    const official = ok(results[0]);
    if (official && Array.isArray(official.images)) live = official.images.map(normalizeOfficial).filter(Boolean);
  }
  const mirror = ok(results[results.length - 1]);
  if (mirror) {
    const one = normalizeMirror(mirror);
    if (one && !live.some(function (x) { return x._urlbase === one._urlbase; })) live.push(one);
  }
  /* 预览卡：外链图片被 <image> 拦截，必须把实时图的缩略图/预览图抓取并转成 base64 才能显示。
     只处理第一张实时图（镜像仅给今日一张），失败则保留外链、由页面 onViewerError 降级。 */
  if (preview && live.length) {
    await Promise.all(live.map(async function (item) {
      const key = item._urlbase;
      if (!key) return;
      const thumbUrl = 'https://www.bing.com/th?id=' + key + '_480x800.jpg';
      try {
        const dataUrl = await imageAsBase64(thumbUrl, 10000);
        if (dataUrl && dataUrl.indexOf('data:image') === 0) {
          item.thumb = dataUrl;
          item.thumbRaw = dataUrl;
          item._local = true;
        } else {
          item.thumb = fallbackPicture();
          item.thumbRaw = item.thumb;
        }
      } catch (error) {
        /* 预览器拦 <image> 外链：图片抓取失败必须用内嵌图兜底，否则首屏空白 */
        item.thumb = fallbackPicture();
        item.thumbRaw = item.thumb;
      }
    }));
  }
  if (live.length) { _liveDaily = live; _liveDailyAt = Date.now(); }
  return live;
}

/* 推荐页：必应每日壁纸在前，其后交错混入各真实主题板块的必应原图，保证内容充足 */
function allSpotItems() {
  const out = [];
  const keys = Object.keys(SPOTLIGHT);
  const maxLen = keys.reduce(function (m, k) { return Math.max(m, SPOTLIGHT[k].length); }, 0);
  const cats = CATEGORIES.reduce(function (map, c) { map[c.id] = c; return map; }, Object.create(null));
  for (let i = 0; i < maxLen; i += 1) {
    keys.forEach(function (k) {
      const row = SPOTLIGHT[k][i];
      const cat = cats[k];
      if (row && cat) out.push(spotItem(cat, row.t, row.p));
    });
  }
  return out.filter(Boolean);
}

async function getWallpapers() {
  /* 实时数据过期则后台刷新一次（不阻塞首屏）：这里只在用户已触发过 live 时给增量 */
  const daily = (_liveDaily && _liveDaily.length) ? _liveDaily : snapshot();
  const spots = allSpotItems().map(localizeItem);
  const merged = merge(daily, spots);
  const source = (_liveDaily && _liveDaily.length) ? 'live' : 'snapshot';
  return { items: merged, source: source, liveCount: daily.length };
}

/* ---------------- 实时：主题板块胶囊（必应 Spotlight 页面） ---------------- */
function spotlightUrl(cat, pill, market) {
  const mkt = market || 'zh-CN';
  return SPOTLIGHT_BASE + '?spotlightid=DS_MountNgauruhoe&ensearch=0&setlang=' + mkt + '&mkt=' + mkt
    + '&q=' + encodeURIComponent((cat && (cat.q || cat.name)) || '') + '&carindexpill=' + (pill || 0)
    + '&carindeximg=0&textorimgcar=text';
}

/* 从 spotlight 页面解析出「类别胶囊」：index + 名称（必应当时真实下发） */
function parsePills(html) {
  const items = [];
  const pattern = /carindexpill=(\d+)[^>]*>([\s\S]{0,300}?)<\/a>/g;
  let matched;
  while ((matched = pattern.exec(html))) {
    const index = parseInt(matched[1], 10);
    const name = repairMojibake(decodeEntities(matched[2].replace(/<[^>]+>/g, ' ')))
      .replace(/\s+/g, ' ').trim();
    if (!name || name.length > 16) continue;
    if (items.some(function (item) { return item.index === index; })) continue;
    items.push({ index: index, name: name });
  }
  return items;
}

/* 从 spotlight 页面解析该类别的真实轮播图 */
function parseSpotlightInfo(html) {
  const at = html.indexOf('_w.spotlightLazyLoadInfo');
  if (at < 0) return null;
  const start = html.indexOf('{', at);
  if (start < 0) return null;
  let depth = 0;
  for (let i = start; i < html.length; i += 1) {
    const ch = html[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try { return JSON.parse(html.slice(start, i + 1)); } catch (error) { return null; }
      }
    }
  }
  return null;
}

function colorFor(index) {
  const palette = ['#4c9f70', '#b5763f', '#3f8fa8', '#c07a3e', '#5f7fa8', '#4a8c8c', '#a8763f', '#7a6fae',
    '#b26a4a', '#3f9c74', '#4a7fb5', '#6b8fa8', '#9a6a9c', '#c9803f', '#8a7a5a', '#5a7a8c'];
  return palette[index % palette.length];
}

/* 拉取实时分类胶囊（板块名称/数量随必应官网变化）；失败返回 null 由调用方降级。
 * 预览卡：分类胶囊来自必应 spotlight 页面，该页面无 CORS 头，浏览器 fetch 必失败；
 *         且无任何 CORS 友好的分类镜像可用。故预览卡不做无谓请求，直接返回 null 走快照。 */
async function categoriesLive() {
  if (isPreviewEnv()) return null;
  try {
    const html = await request(spotlightUrl(null, 0, 'zh-CN'), 12000, true);
    const pills = parsePills(String(html));
    if (!pills || !pills.length) return null;
    /* 与快照分类按名称匹配，补齐封面/描述；新增类别用调色板生成色 */
    const byName = Object.create(null);
    CATEGORIES.forEach(function (c) { byName[c.name] = c; });
    const cats = pills.map(function (p, i) {
      const base = byName[p.name] || {};
      return {
        id: base.id || ('live-' + p.index),
        name: p.name,
        q: base.q || p.name,
        market: 'zh-CN',
        index: p.index,
        count: base.count || 8,
        cover: base.cover || '',
        color: base.color || colorFor(p.index),
        desc: base.desc || '必应精选',
        _live: true
      };
    });
    _liveCats = cats; _liveCatsAt = Date.now();
    return cats;
  } catch (error) { return null; }
}

/* 拉取某分类的实时轮播图；失败返回 null。
 * 预览卡：必应 spotlight 页面无 CORS，浏览器取不到，直接降级快照。 */
async function spotlightLive(cat) {
  if (!cat || isPreviewEnv()) return null;
  try {
    const html = await request(spotlightUrl(cat, cat.index >= 0 ? cat.index : 0, cat.market || 'zh-CN'), 12000, true);
    const info = parseSpotlightInfo(String(html));
    if (!info || !Array.isArray(info.FullScreenUrls) || !info.FullScreenUrls.length) return null;
    const titles = info.HeadingTexts || [];
    const items = info.FullScreenUrls.map(function (u, i) {
      const matched = /[?&]id=([^&]+)/.exec(u);
      if (!matched) return null;
      let title = String(titles[i] || '').trim();
      const prefix = (cat.q || cat.name) + '，';
      if (title.indexOf(prefix) === 0) title = title.slice(prefix.length).trim();
      return spotItem(cat, repairMojibake(title) || cat.name, decodeURIComponent(matched[1]));
    }).filter(Boolean);
    if (items.length) { _liveSpot[cat.id] = items; return items; }
  } catch (error) { /* 降级快照 */ }
  return null;
}

/* 兜底图：任意一张本地内嵌 base64 壁纸 */
function fallbackPicture() {
  const keys = Object.keys(LOCAL.WALLPAPERS || {});
  return keys.length ? LOCAL.WALLPAPERS[keys[0]] : '';
}

/* 实时刷新状态（供 UI 展示角标） */
function liveStatus() {
  return {
    daily: !!(_liveDaily && _liveDaily.length),
    cats: !!(_liveCats && _liveCats.length),
    dailyAt: _liveDailyAt,
    catsAt: _liveCatsAt
  };
}

module.exports = {
  isPreviewEnv: isPreviewEnv,
  fallbackPicture: fallbackPicture,
  getWallpapers: getWallpapers,
  dailyLive: dailyLive,
  snapshot: snapshot,
  categoriesLive: categoriesLive,
  spotlightLive: spotlightLive,
  refreshDaily: dailyLive,
  liveStatus: liveStatus,
  spotlight: function (cat, useLive) {
    if (!cat) return [];
    const cached = _liveSpot[cat.id];
    if (useLive && cached && cached.length) {
      return cached.map(localizeItem).filter(Boolean);
    }
    const rows = SPOTLIGHT[cat.id] || [];
    return rows.map(function (r) { return localizeItem(spotItem(cat, r.t, r.p)); }).filter(Boolean);
  },
  spotlightUrl: spotlightUrl,
  categories: function () {
    const source = (_liveCats && _liveCats.length) ? _liveCats : CATEGORIES;
    /* 封面用内嵌 base64（预览/真机都有画面），同时保留远程地址供需要时使用 */
    return source.map(function (c) {
      const pic = (LOCAL.COVERS && LOCAL.COVERS[c.id]) || '';
      const remote = c.cover ? ('https://www.bing.com/th?id=' + c.cover + '&w=480&h=800&rs=1&c=1') : '';
      return Object.assign({}, c, { cover: pic || remote, coverRemote: remote });
    });
  },
  categoryById: function (id) {
    const source = (_liveCats && _liveCats.length) ? _liveCats : CATEGORIES;
    return source.find(function (c) { return c.id === id; }) || null;
  }
};
