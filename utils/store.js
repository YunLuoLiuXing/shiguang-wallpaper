/* 收藏 / 下载记录数据层：本地优先 + 云端同步。
 * - 所有读操作走本地（界面零延迟、预览环境可用）；
 * - 每次增/删立即写本地并后台同步到云端；
 * - 登录成功后把云端记录拉回本地合并（换设备可见同一份数据）；
 * - 网络/未登录失败一律静默，不影响本地使用。 */
const KEY_FAV = 'shiguang.favorites.v1';
const KEY_DL = 'shiguang.downloads.v1';
const KEY_SYNC = 'shiguang.lastSync.v1';
const KEY_PROFILE = 'shiguang.profile.v1';

function read(key, fallback) {
  try { const v = wx.getStorageSync(key); return (v === '' || v == null) ? fallback : v; }
  catch (error) { return fallback; }
}
function write(key, value) {
  try { wx.setStorageSync(key, value); return true; } catch (error) { return false; }
}

function favorites() { const v = read(KEY_FAV, []); return Array.isArray(v) ? v : []; }
function downloads() { const v = read(KEY_DL, []); return Array.isArray(v) ? v : []; }

function upsert(key, list, item) {
  const next = list.filter(function (x) { return x && x.id !== item.id; });
  next.unshift(Object.assign({}, item, { ts: item.ts || Date.now() }));
  write(key, next);
  return next;
}
function removeFrom(key, id) {
  const next = read(key, []).filter(function (x) { return x && x.id !== id; });
  write(key, next);
  return next;
}
function has(list, id) { return list.some(function (x) { return x && x.id === id; }); }

function isFavorite(id) { return has(favorites(), id); }
function toggleFavorite(item) {
  if (isFavorite(item.id)) { removeFrom(KEY_FAV, item.id); _cloudRemove('favorites', item.id); return false; }
  upsert(KEY_FAV, favorites(), item); _cloudAdd('favorites', item); return true;
}
function addFavorite(item) { upsert(KEY_FAV, favorites(), item); _cloudAdd('favorites', item); }
function removeFavorite(id) { removeFrom(KEY_FAV, id); _cloudRemove('favorites', id); }
function addDownload(item) { upsert(KEY_DL, downloads(), item); _cloudAdd('downloads', item); }
function removeDownload(id) { removeFrom(KEY_DL, id); _cloudRemove('downloads', id); }
function clearDownloads() {
  const ids = downloads().map(function (x) { return x.id; });
  write(KEY_DL, []);
  ids.forEach(function (id) { _cloudRemove('downloads', id); });
}

function lastSync() { return read(KEY_SYNC, ''); }

/* 用户资料：头像(base64) + 昵称，单机即时写，云端同步 */
function profile() {
  const v = read(KEY_PROFILE, {});
  return {
    nickname: (v && typeof v.nickname === 'string') ? v.nickname : '',
    avatar: (v && typeof v.avatar === 'string') ? v.avatar : '',
    ts: (v && typeof v.ts === 'number') ? v.ts : 0
  };
}
function saveProfile(patch) {
  const next = Object.assign(profile(), patch || {});
  next.ts = (patch && typeof patch.ts === 'number') ? patch.ts : Date.now();
  write(KEY_PROFILE, next);
  if (!patch || typeof patch.ts !== 'number') _cloudPushProfile(); // 云端拉回的写入不再回推
  return next;
}

/* ==================== 云端同步 ==================== */
const COLUMNS = ['id', 'wall_id', 'title', 'subtitle', 'thumb', 'full_url', 'raw_url', 'source', 'created_at'];
function fromRow(row) {
  return {
    id: row.wall_id, rowId: row.id,
    title: row.title || '未命名壁纸', subtitle: row.subtitle || '',
    thumb: row.thumb || '', full: row.full_url || '', raw: row.raw_url || '',
    source: row.source || '', ts: row.created_at ? Date.parse(row.created_at) || Date.now() : Date.now()
  };
}
function toRow(item) {
  return {
    wall_id: String(item.id || ''),
    title: item.title || '未命名壁纸', subtitle: item.subtitle || '',
    thumb: item.thumb || '', full_url: item.full || '', raw_url: item.raw || '',
    source: item.source || ''
  };
}
const OPTIONS = {
  columns: COLUMNS, fromRow: fromRow, toRow: toRow,
  orderBy: { column: 'created_at', ascending: false }
};

let _access = null;
let _cloudTried = false;
function access(kind) {
  if (_cloudTried && !_access) return null;
  try {
    if (!_access) {
      const c = require('./cloud').cloud;
      const { createTableAccess } = require('./workbuddy-data-access');
      const PROFILE_OPTIONS = {
        columns: ['id', 'nickname', 'avatar', 'profile_ts'],
        fromRow: function (row) {
          return { rowId: row.id, nickname: row.nickname || '', avatar: row.avatar || '', ts: Number(row.profile_ts) || 0 };
        },
        toRow: function (p) {
          return { nickname: p.nickname || '', avatar: p.avatar || '', profile_ts: p.ts || Date.now() };
        }
      };
      _access = {
        favorites: createTableAccess(c, Object.assign({ table: 'wallpaper_favorites' }, OPTIONS)),
        downloads: createTableAccess(c, Object.assign({ table: 'wallpaper_downloads' }, OPTIONS)),
        profile: createTableAccess(c, Object.assign({ table: 'wallpaper_profile' }, PROFILE_OPTIONS))
      };
    }
    _cloudTried = true;
    return _access[kind];
  } catch (error) { _cloudTried = true; return null; }
}
function preview() {
  try { return typeof window !== 'undefined' && typeof document !== 'undefined'; }
  catch (e) { return false; }
}
async function session() {
  if (preview()) return null;
  try {
    const app = getApp();
    if (app && app.globalData && app.globalData.isPreview) return null;
    const r = await (app ? app.ensureSession() : Promise.resolve(null));
    if (!r || r.error || !r.data) return null;
    return r.data;
  } catch (error) { return null; }
}

/* 单条新增后台同步（fire-and-forget） */
function _cloudAdd(kind, id) {
  setTimeout(function () {
    session().then(function (sess) {
      if (!sess) return;
      const a = access(kind);
      if (!a) return;
      const item = (kind === 'favorites' ? favorites() : downloads()).find(function (x) { return x.id === id; });
      if (!item) return;
      a.list().then(function (res) {
        if (res.error) return;
        if ((res.data || []).some(function (r) { return r.id === id; })) return;
        return a.create(item);
      }).catch(function () {});
    }).catch(function () {});
  }, 0);
}
/* 单条删除后台同步 */
function _cloudRemove(kind, id) {
  setTimeout(function () {
    session().then(function (sess) {
      if (!sess) return;
      const a = access(kind);
      if (!a) return;
      a.list().then(function (res) {
        if (res.error) return;
        const hit = (res.data || []).find(function (r) { return r.id === id; });
        if (hit) return a.remove(hit.rowId);
      }).catch(function () {});
    }).catch(function () {});
  }, 0);
}

/* 推送本地全部记录到云端（登录同步 / 手动同步） */
async function pushAll() {
  const sess = await session();
  if (!sess) return { ok: false, reason: '未登录' };
  let added = 0;
  for (const kind of ['favorites', 'downloads']) {
    const a = access(kind);
    if (!a) continue;
    const res = await a.list();
    if (res.error) continue;
    const remoteIds = (res.data || []).map(function (r) { return r.id; });
    const local = kind === 'favorites' ? favorites() : downloads();
    for (const item of local) {
      if (remoteIds.indexOf(item.id) >= 0) continue;
      const r = await a.create(item);
      if (!r.error) added += 1;
    }
  }
  return { ok: true, added: added };
}

/* 从云端拉取并合并到本地（换设备可见）：云端有、本地无 -> 写入本地 */
async function pullAll() {
  const sess = await session();
  if (!sess) return { ok: false, reason: '未登录', added: 0 };
  let added = 0;
  for (const kind of ['favorites', 'downloads']) {
    const a = access(kind);
    if (!a) continue;
    const res = await a.list();
    if (res.error) continue;
    const key = kind === 'favorites' ? KEY_FAV : KEY_DL;
    const local = read(key, []);
    let next = local.slice();
    (res.data || []).forEach(function (row) {
      if (!has(next, row.id)) { next.unshift(row); added += 1; }
    });
    if (added) write(key, next);
  }
  if (added) write(KEY_SYNC, Date.now());
  return { ok: true, added: added };
}

/* 用户资料云端同步：按时间戳决定方向（后改的覆盖先改的） */
async function pullProfile() {
  const sess = await session();
  if (!sess) return { ok: false, reason: '未登录' };
  const a = access('profile');
  if (!a) return { ok: false, reason: '云端不可用' };
  const res = await a.list();
  if (res.error) return { ok: false, reason: (res.error && res.error.message) || '读取失败' };
  const rows = res.data || [];
  if (rows.length === 0) return { ok: true, changed: false };
  const remote = rows[0];
  const local = profile();
  // 云端更新才覆盖本地（saveProfile 带 ts 写入，避免回推死循环）
  if (Number(remote.ts) > Number(local.ts || 0)) {
    saveProfile({ nickname: remote.nickname, avatar: remote.avatar, ts: remote.ts });
    return { ok: true, changed: true };
  }
  return { ok: true, changed: false };
}

async function pushProfile() {
  const sess = await session();
  if (!sess) return { ok: false, reason: '未登录' };
  const a = access('profile');
  if (!a) return { ok: false, reason: '云端不可用' };
  const local = profile();
  // 空资料不写云端，避免覆盖其它设备已有资料
  if (!local.nickname && !local.avatar) return { ok: true, added: 0 };
  const res = await a.list();
  if (res.error) return { ok: false, reason: (res.error && res.error.message) || '读取失败' };
  const rows = res.data || [];
  if (rows.length === 0) {
    const r = await a.create(local);
    return { ok: !r.error, added: r.error ? 0 : 1 };
  }
  const remote = rows[0];
  if (Number(local.ts) > Number(remote.ts || 0)) {
    const r = await a.update(remote.rowId, local);
    return { ok: !r.error, added: r.error ? 0 : 1 };
  }
  return { ok: true, added: 0 };
}

/* 单条资料后台同步（保存头像昵称后 fire-and-forget） */
function _cloudPushProfile() {
  setTimeout(function () {
    pushProfile().catch(function () {});
  }, 0);
}

/* 一次完整同步：先推本地，再拉云端（手动同步按钮 / 登录成功调用） */
async function syncNow() {
  const push = await pushAll();
  if (!push.ok) return push;
  await pushProfile();
  const pull = await pullAll();
  await pullProfile();
  return { ok: true, pushed: push.added, pulled: pull.added || 0 };
}

module.exports = {
  favorites: favorites,
  downloads: downloads,
  isFavorite: isFavorite,
  toggleFavorite: toggleFavorite,
  addFavorite: addFavorite,
  removeFavorite: removeFavorite,
  addDownload: addDownload,
  removeDownload: removeDownload,
  clearDownloads: clearDownloads,
  lastSync: lastSync,
  profile: profile,
  saveProfile: saveProfile,
  pullProfile: pullProfile,
  pushProfile: pushProfile,
  syncNow: syncNow,
  pullAll: pullAll,
  pushAll: pushAll
};
