/* 拾光壁纸 · 主页面（1:1 复刻 H5 的三页 + 悬浮玻璃导航 + 全屏预览 + 设置抽屉） */
const app = getApp();
const icons = require('../../utils/icons');
const appLogo = require('../../utils/app-logo');
const bing = require('../../utils/bing');
const store = require('../../utils/store');
const lunar = require('../../utils/lunar');

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
function pad(n) { return String(n).padStart(2, '0'); }
/* 文件大小展示：MB 保留两位，不足 1MB 用 KB */
function fmtBytes(bytes) {
  if (!bytes) return '';
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(2) + ' MB';
  return Math.round(bytes / 1024) + ' KB';
}

Page({
  data: {
    sys: { statusBarHeight: 20, safeBottom: 0, windowWidth: 375, windowHeight: 667 },
    capsuleBtn: null,
    icons: icons,
    appLogo: appLogo,
    page: 'recommend',
    recommendScrolled: false,   // 推荐页是否已下滑（控制胶囊按钮切换为回到顶部）
    scrollIntoView: '',         // 顶部锚点：配合 scroll-with-animation 播放回顶动画

    /* 头部时间栏 */
    greetDate: '',
    greetLunar: '',
    almanac: [],

    /* 推荐页 */
    hero: null,
    recent: [],
    recentTotal: 0,        // 往日推荐全量张数（含未加载）
    recentHasMore: false,  // 是否还有更多可加载
    recentLoading: false,  // 触底加载中（防重复触发）
    sourceBadge: '高清图库 · 正在加载',
    historyCount: '',
    loading: true,

    /* 分类页 */
    categories: [],
    categoryCount: 0,
    categoryTotal: 0,
    categoryQuery: '',
    categoryFiltered: [],
    syncLabel: '同步中',
    syncing: false,

    /* 我的页 */
    mineTab: 'favorites',
    mineTabIndex: 0,
    mineList: [],
    account: { loggedIn: false, syncing: false, syncedText: '', preview: false, avatar: '', nickname: '', nicknameStyle: 'font-size:26rpx;text-align:left;' },

    /* 悬浮导航 */
    activeIndex: 0,
    dragX: 0,
    dragging: false,
    tabHover: -1,

    /* 全屏预览 */
    viewerOpen: false,
    viewerItems: [],
    viewerIndex: 0,
    viewerItem: null,
    viewerCounter: '',
    viewerCaption: '',
    viewerSub: '',
    viewerFav: false,
    viewerTransform: 'translate(0px,0px) scale(1)',
    viewerDragX: 0,
    viewerDragY: 0,
    viewerAnim: false,        // true 时图片松手后的位移带动画过渡
    chromeHidden: false,
    viewerLoading: false,
    infoPanel: false,
    infoText: '',
    sourceLink: 'https://www.bing.com/',
    viewerActIndex: 0,        // 预览操作栏滑块位置（0 详情 / 1 下载 / 2 收藏）

    /* 操作控件滑块：与底部导航同款，可点可拖 */
    barDragX: 0,
    barDragging: false,
    barName: '',
    barHover: -1,

    /* 设置抽屉 / 提示 / 确认 */
    settingsOpen: false,
    toastText: '',
    toastVisible: false,
    confirmOpen: false,
    confirmTitle: '',
    confirmDesc: '',
    confirmOkText: '确定',
    confirmSingle: false,
    confirmDark: false,       // 叠在壁纸/深色上时用深色玻璃
    confirmIndex: 1,          // 玻璃条滑块位置：0 取消 / 1 确定（单按钮时固定 0）

    /* 开屏页 */
    splashDone: false,
    splashLeaving: false
  },

  /* 内部（非视图）字段必须挂在 Page 实例顶层，不能放进 data。
   * 放进 data 后只能通过 this.data._registry 访问；代码里用的是 this._registry，
   * 会得到 undefined，导致 _register 抛错、loadWallpapers 中断，首屏永远空白。 */
  _registry: {},
  _confirmResolve: null,
  _gesture: null,
  _lastTap: 0,
  _longPressTimer: null,

  onLoad: function () {
    // 双保险：显式在实例上初始化，确保 _register / _findInLists 等访问到有效对象
    this._registry = {};
    this._confirmResolve = null;
    this._gesture = null;
    this._lastTap = 0;
    this._longPressTimer = null;
    this._returning = false;      // 是否正在平滑回顶
    this._lastTop = 0;            // 推荐页最近一次滚动位置
    this._topRefreshTimer = null;
    this._stepTimer = null;       // 预览层左右切图过渡
    this._returnTimer = null;     // 预览层手势返回
    this._dragTimer = null;       // 预览层拖动回弹
    this._bar = null;             // 操作控件滑块拖动状态
    this._barSuppressTap = 0;     // 拖动结束后短暂屏蔽 tap，避免重复触发
    this._recentPool = [];        // 往日推荐全量已装饰卡片（内存持有，仅分批 setData 到视图）
    this._recentPageSize = 24;    // 触底每次追加张数
    this._endModalShown = false;  // 「已到底」可爱弹窗本次会话是否已弹过
    // 开屏页：启动即展示，数据就绪后收起；超时兜底，避免异常时一直停在开屏
    this._splashStart = Date.now();
    this._splashLeaving = false;
    this._splashDone = false;
    clearTimeout(this._splashTimer);
    clearTimeout(this._splashMaxTimer);
    this._splashMaxTimer = setTimeout(function () {
      this._dismissSplash(false);
    }.bind(this), 3400);
    const s = app.globalData;
    this.setData({
      sys: { statusBarHeight: s.statusBarHeight, safeBottom: s.safeBottom, windowWidth: s.windowWidth, windowHeight: s.windowHeight }
    });
    this._layoutCapsuleBtn();
    this._renderGreeting();
    if (this._greetTimer) clearInterval(this._greetTimer);
    this._greetTimer = setInterval(this._renderGreeting.bind(this), 30000); // 分钟级刷新，去掉秒
    this._buildCategories();
    this.loadWallpapers();
    this.refreshMine();
    this._loadProfile();
    this._initAccount();
  },

  /* 昵称展示样式：短昵称居中放大，长昵称靠左并按字数自适应缩小 */
  _nicknameStyle: function (name) {
    const n = (name || '').trim();
    if (!n) return 'font-size:26rpx;text-align:left;font-weight:500;color:#9aa6a1;';
    // 中文按 1 字宽，英文/数字按 0.6 字宽估算显示宽度
    let units = 0;
    for (const ch of n) units += /[\u4e00-\u9fa5]/.test(ch) ? 1 : 0.6;
    if (units <= 4) return 'font-size:34rpx;text-align:center;font-weight:700;'; // 短昵称居中、大一号
    const size = Math.max(20, Math.round(34 - (units - 4) * 3)); // 长昵称自适应缩小，最小 20rpx
    return 'font-size:' + size + 'rpx;text-align:left;font-weight:700;';
  },

  /* 读取本地头像昵称资料到账号区 */
  _loadProfile: function () {
    try {
      const p = store.profile();
      const name = p.nickname || '';
      this.setData({ 'account.avatar': p.avatar || '', 'account.nickname': name, 'account.nicknameStyle': this._nicknameStyle(name) });
    } catch (error) {}
  },

  /* 账号：自动登录（onLaunch 已发起），等待会话就绪后首次同步 */
  _initAccount: function () {
    const self = this;
    const preview = !!(app.globalData && app.globalData.isPreview);
    this.setData({ 'account.preview': preview });
    if (preview) {
      this.setData({ 'account.syncedText': '预览模式 · 数据存本机' });
      return;
    }
    const finish = function (ok) {
      self.setData({ 'account.loggedIn': !!ok });
      if (ok) self._doSync(true);
      else self.setData({ 'account.syncedText': '未登录 · 点此同步' });
    };
    // 复用 onLaunch 已发起的登录（signIn 内部去重），拿到最终登录态
    try { app.signIn().then(finish); }
    catch (e) { finish(false); }
  },

  /* 执行一次同步并更新账号区文案 */
  _doSync: function (silent) {
    const self = this;
    this.setData({ 'account.syncing': true, 'account.syncedText': '同步中…' });
    store.syncNow().then(function (r) {
      self.setData({
        'account.syncing': false,
        'account.loggedIn': true,
        'account.syncedText': r && r.ok ? ('已同步 · ' + self._syncTime()) : '同步失败 · 点此重试'
      });
      self.refreshMine();
      self._loadProfile();
      if (!silent && r && r.ok) self.showToast('收藏与下载已同步到云端');
    }).catch(function () {
      self.setData({ 'account.syncing': false, 'account.syncedText': '同步失败 · 点此重试' });
      if (!silent) self.showToast('同步失败，请检查网络后重试');
    });
  },
  _syncTime: function () {
    const d = new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  },
  /* 微信头像填写能力：chooseAvatar 拿到临时文件路径，读取为 base64 后本地保存并同步云端 */
  onChooseAvatar: function (e) {
    const self = this;
    const url = e && e.detail && e.detail.avatarUrl;
    if (!url) return;
    try {
      wx.getFileSystemManager().readFile({
        filePath: url,
        encoding: 'base64',
        success: function (res) {
          const b64 = res && res.data ? res.data : '';
          if (!b64) return;
          const dataUrl = 'data:image/png;base64,' + b64;
          store.saveProfile({ avatar: dataUrl });
          self.setData({ 'account.avatar': dataUrl });
          self.showToast('头像已更新');
        },
        fail: function () { self.showToast('头像读取失败，请重试'); }
      });
    } catch (error) { this.showToast('头像读取失败，请重试'); }
  },

  /* 点击昵称位：真机上透明昵称输入框覆盖在此，点击即拉起微信昵称带出；预览态给提示 */
  onNicknameTap: function () {
    if (this.data.account.preview) this.showToast('请在真机点击获取微信昵称');
  },

  /* 微信昵称填写能力：用户确认带出昵称时实时显示 */
  onNicknameInput: function (e) {
    const value = (e && e.detail && e.detail.value || '').trim();
    this.setData({ 'account.nickname': value, 'account.nicknameStyle': this._nicknameStyle(value) });
  },

  /* 微信昵称填写能力：失焦/确认时保存 */
  onNicknameBlur: function (e) {
    if (this.data.account.preview) return;
    const value = (e && e.detail && e.detail.value || '').trim();
    if (!value) return;
    const cur = store.profile();
    if (cur.nickname === value) return;
    store.saveProfile({ nickname: value });
    this.setData({ 'account.nickname': value, 'account.nicknameStyle': this._nicknameStyle(value) });
  },

  onAccountTap: function () {
    const self = this;
    if (this.data.account.preview) { this.showToast('预览模式无法登录，请在真机使用'); return; }
    if (!this.data.account.loggedIn) {
      this.setData({ 'account.syncedText': '登录中…' });
      app.signIn().then(function (ok) {
        if (ok) { self.setData({ 'account.loggedIn': true }); self._doSync(false); }
        else self.setData({ 'account.syncedText': '登录失败 · 点此重试' });
      });
      return;
    }
    this._doSync(false);
  },

  onUnload: function () {
    if (this._greetTimer) clearInterval(this._greetTimer);
    clearTimeout(this._stepTimer);
    clearTimeout(this._returnTimer);
    clearTimeout(this._dragTimer);
    clearTimeout(this._longPressTimer);
    clearTimeout(this._topRefreshTimer);
    clearTimeout(this._splashTimer);
    clearTimeout(this._splashMaxTimer);
  },

  /* 把设置入口定位到右上角胶囊按钮左侧并垂直居中对齐（单位 px） */
  _layoutCapsuleBtn: function () {
    const s = app.globalData;
    const cap = s.capsule;
    const size = 32;                       // 按钮直径，与胶囊高度相近
    const gap = 6;                         // 与胶囊的间距（贴近胶囊）
    let right, top;
    if (cap && typeof cap.left === 'number') {
      // right = 按钮右边缘到屏幕右侧的距离 = 屏宽 - 胶囊左边缘 + 间距
      right = Math.round((s.windowWidth || 375) - cap.left + gap);
      top = Math.round(cap.top + (cap.height - size) / 2);
    } else {
      // 兜底：胶囊左边缘通常距屏幕右侧约 97px（宽约 87 + 右间距 10）
      right = 97 + gap;
      top = (s.statusBarHeight || 20) + 6;
    }
    this.setData({ capsuleBtn: { right: right, top: top, size: size } });
  },

  onShow: function () {
    this._renderGreeting();
    // 每次进入页面重新读取胶囊位置并对齐按钮，避免首次 onLaunch 拿到过时坐标导致高度不一致
    try {
      if (wx.getMenuButtonBoundingClientRect) app.globalData.capsule = wx.getMenuButtonBoundingClientRect();
    } catch (error) {}
    this._layoutCapsuleBtn();
    if (this.data.page === 'mine') this.refreshMine();
  },

  /* ---------------- 开屏页 ---------------- */
  /* 首屏数据已就绪：等最短展示时长走完再收起，避免"闪一下就没了" */
  _splashReady: function () {
    if (this._splashDone || this._splashLeaving) return;
    const self = this;
    const elapsed = Date.now() - (this._splashStart || 0);
    const MIN_HOLD = 1350;
    const wait = Math.max(0, MIN_HOLD - elapsed);
    clearTimeout(this._splashTimer);
    this._splashTimer = setTimeout(function () { self._dismissSplash(false); }, wait);
  },

  /* 轻触跳过：开始 420ms 内的点击忽略，避免误触后什么都没看到 */
  onSplashTap: function () {
    if (Date.now() - (this._splashStart || 0) < 420) return;
    this._dismissSplash(true);
  },

  /* 收起开屏：先播淡出+微放大动画，动画结束后从节点上移除 */
  _dismissSplash: function (byUser) {
    if (this._splashDone || this._splashLeaving) return;
    const self = this;
    this._splashLeaving = true;
    clearTimeout(this._splashTimer);
    clearTimeout(this._splashMaxTimer);
    this.setData({ splashLeaving: true });
    this._splashTimer = setTimeout(function () {
      self._splashDone = true;
      self._splashLeaving = false;
      self.setData({ splashDone: true, splashLeaving: false });
    }, 540);
  },

  /* ---------------- 头部时间 / 农历 / 节日节气 ---------------- */
  _renderGreeting: function () {
    const now = new Date();
    const dateLine = now.getFullYear() + '.' + pad(now.getMonth() + 1) + '.' + pad(now.getDate()) +
      ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes());
    const lunarLine = lunar.greetingLunar(now);
    const rows = [];
    const festival = lunar.festivalOf(now);
    const term = lunar.termOf(now);
    if (festival) rows.push({ label: festival, cls: 'is-festival' });
    if (term && term !== festival) rows.push({ label: term, cls: 'is-term' });
    this.setData({ greetDate: dateLine, greetLunar: lunarLine, almanac: rows });
  },

  /* ---------------- 推荐页 ---------------- */
  async loadWallpapers(opts) {
    const options = opts || {};
    if (!options.silent) this.setData({ loading: true });
    const result = await bing.getWallpapers();
    this._renderWallpapers(result);
    // 首屏内容已渲染，通知开屏页可以收起了
    this._splashReady();
    // 后台拉一次必应实时数据：拿到后无感替换首屏（今日推荐真正每日更新）
    if (!options.noLive && !this._liveLoading) this._refreshLiveDaily(false);
  },

  _renderWallpapers: function (result) {
    const items = (result && result.items) || [];
    this._register(items);
    const hero = items[0] || null;
    // 卡片缩略图为内嵌 base64，单次 setData 有约 1MB 上限。
    // 全量卡片只在内存里装饰一次存 _recentPool，首屏只渲染前 RECENT_FIRST 张，
    // 其余由触底 _loadMoreRecent 增量追加，避免一次性塞入超体积。
    const pool = items.slice(1).map(this._decorateCard.bind(this));
    this._recentPool = pool;
    const first = pool.slice(0, 48);
    const live = !!(result && result.source === 'live');
    // 快照/预览状态统一显示「每日更新」，不再暴露「内置快照」这种像旧数据的措辞；
    // 实时拉取成功后仍显示「实时」，让用户能区分两种数据状态。
    const badge = live ? '必应每日壁纸 · 实时' : '必应 · 每日更新';
    this.setData({
      hero: hero ? this._decorateCard(hero) : null,
      recent: first,
      recentTotal: pool.length,
      recentHasMore: pool.length > first.length,
      sourceBadge: badge,
      historyCount: pool.length ? pool.length + ' 张推荐壁纸' : '高清壁纸',
      loading: false
    });
  },

  /* 往日推荐触底加载：从 _recentPool 取下一批，用数组路径增量 setData，
   * 只传新增卡片（含 base64），不重复传已渲染项，避免单次 setData 超 1MB。 */
  _loadMoreRecent: function () {
    const pool = this._recentPool || [];
    const loaded = (this.data.recent || []).length;
    if (!this.data.recentHasMore || this._recentLoading || loaded >= pool.length) return;
    this._recentLoading = true;
    const size = this._recentPageSize || 24;
    const end = Math.min(loaded + size, pool.length);
    const finished = end >= pool.length;
    // 还有下一批时才弹「加载中」悬浮提示；最后一批让位给「全部看完」提示，避免撞车
    if (!finished) this.showLoadingToast('✨ 正在翻出更多壁纸…');
    const patch = {};
    for (let i = loaded; i < end; i += 1) patch['recent[' + i + ']'] = pool[i];
    patch.recentHasMore = !finished;
    this.setData(patch);
    this._recentLoading = false;
    if (!finished) this.hideLoadingToast();
    // 全部加载完成时弹一次悬浮提示，几秒后自动消失（每次进入页面/刷新只弹一次）
    if (finished && !this._endModalShown) {
      this._endModalShown = true;
      const self = this;
      setTimeout(function () { self.showToast('🎉 哇，全部看完啦！' + pool.length + ' 张壁纸都翻到咯～', 3000); }, 360);
    }
  },

  onRecommendLower: function () { this._loadMoreRecent(); },

  /* 卡片图片解码完成：标记已加载，撤掉骨架屏 */
  onCardImgLoad: function (e) {
    const id = e.currentTarget.dataset.id;
    const scope = e.currentTarget.dataset.scope;
    const key = scope === 'hero' ? 'hero' : (scope === 'mine' ? 'mineList' : 'recent');
    if (key === 'hero') {
      if (this.data.hero && this.data.hero.id === id) this.setData({ 'hero._imgLoaded': true });
      return;
    }
    const list = this.data[key] || [];
    for (let i = 0; i < list.length; i += 1) {
      if (list[i] && list[i].id === id && !list[i]._imgLoaded) {
        this.setData({ [key + '[' + i + ']._imgLoaded']: true });
        break;
      }
    }
  },

  /* 拉取今日推荐的实时数据；silent 模式下成功才替换，失败保持原样 */
  _refreshLiveDaily: async function (manual) {
    if (this._liveLoading) return { ok: false, busy: true };
    this._liveLoading = true;
    try {
      const live = await bing.dailyLive(8);
      if (live && live.length) {
        const result = await bing.getWallpapers();
        this._renderWallpapers(result);
        if (manual) this.showToast('今日推荐已更新 ' + live.length + ' 张', 1800);
      } else if (manual) {
        this.showToast('实时数据暂不可用，展示内置精选', 2200);
      }
      return { ok: !!(live && live.length) };
    } catch (error) {
      if (manual) this.showToast('实时数据暂不可用，展示内置精选', 2200);
      return { ok: false };
    } finally {
      this._liveLoading = false;
    }
  },

  onRefresh: function () { this.loadWallpapers(); this.showToast('正在刷新今日壁纸'); },

  /* 推荐页滚动：下滑超过阈值时把胶囊按钮切换为「回到顶部」 */
  onRecommendScroll: function (e) {
    const top = (e.detail && e.detail.scrollTop) || 0;
    this._lastTop = top;
    // 平滑回顶动画结束（滚到最上方）后再刷新内容
    if (this._returning && top <= 2) this._onReturnTopDone();
    const scrolled = top > 120;
    if (scrolled !== this.data.recommendScrolled) this.setData({ recommendScrolled: scrolled });
  },

  /* 胶囊左侧按钮：顶部=刷新，下滑后=回到顶部并刷新 */
  onCapsuleAction: function () {
    if (this.data.recommendScrolled) {
      this._returnToTop();
    } else {
      this.onRefresh();
    }
  },

  /* 平滑回到顶部：
     1) 真机优先用 ScrollViewContext.scrollTo（可指定时长，动画最稳）；
     2) 拿不到上下文就退回 scroll-into-view 锚点 + scroll-with-animation；
     3) 180ms 后位置没有上移就退回锚点，避免"点了没反应"。 */
  _returnToTop: function () {
    const self = this;
    this._returning = true;
    this._anchorDone = false;
    this._topAtTap = this._lastTop || 0;
    this._goAnchor = function () {
      if (self._anchorDone) return;
      self._anchorDone = true;
      self.setData({ scrollIntoView: '' }, function () {
        self.setData({ scrollIntoView: 'rec-top' });
      });
    };
    try {
      wx.createSelectorQuery().in(this).select('#rec-scroll').node(function (res) {
        const ctx = res && res.node;
        if (ctx && typeof ctx.scrollTo === 'function') {
          ctx.scrollTo({ top: 0, animated: true, duration: 320 });
        } else {
          self._goAnchor();
        }
      }).exec();
    } catch (error) {
      this._goAnchor();
    }
    // 看门狗：180ms 后位置没有明显上移，说明上面的方式没生效，退回锚点滚动
    setTimeout(function () {
      if (self._returning && (self._lastTop || 0) > self._topAtTap - 40) self._goAnchor();
    }, 180);
    // 兜底：即使没收到 scroll 事件，也在动画时长后完成刷新
    clearTimeout(this._topRefreshTimer);
    this._topRefreshTimer = setTimeout(function () { self._onReturnTopDone(); }, 720);
  },

  _onReturnTopDone: function () {
    if (!this._returning) return;
    this._returning = false;
    clearTimeout(this._topRefreshTimer);
    this._topRefreshTimer = null;
    this.loadWallpapers();
    this.showToast('已回到顶部并刷新');
  },

  /* ---------------- 分类页 ---------------- */
  _buildCategories: function () {
    const cats = bing.categories();
    const list = cats.map(function (c) {
      return Object.assign({}, c, {
        countText: c.count ? c.count + ' 张' : '高清精选',
        desc: c.desc || '高清精选',
        coverUrl: c.cover || ''
      });
    });
    const total = list.reduce(function (s, c) { return s + (Number(c.count) || 0); }, 0);
    this.setData({ categories: list, categoryFiltered: list, categoryCount: list.length, categoryTotal: total });
  },

  onSearch: function (e) {
    const q = (e.detail.value || '').trim();
    const filtered = q ? this.data.categories.filter(function (c) {
      return c.name.indexOf(q) >= 0 || (c.desc || '').indexOf(q) >= 0 || (c.market || '').indexOf(q) >= 0;
    }) : this.data.categories;
    this.setData({ categoryQuery: q, categoryFiltered: filtered });
  },
  onClearSearch: function () { this.setData({ categoryQuery: '', categoryFiltered: this.data.categories }); },
  /* 同步按钮：真正拉取实时数据并刷新；预览卡走 CORS 镜像拉今日图，真机走必应官方接口。
     分类胶囊仅在真机可实时（预览卡受必应页面 CORS 限制，如实说明）。 */
  onSyncThemes: async function () {
    if (this.data.syncing) return;
    const preview = bing.isPreviewEnv && bing.isPreviewEnv();
    this.setData({ syncing: true, syncLabel: '同步中' });
    const self = this;
    let cats = null;
    let daily = null;
    try {
      const results = await Promise.allSettled([bing.categoriesLive(), bing.dailyLive(8)]);
      if (results[0] && results[0].status === 'fulfilled') cats = results[0].value;
      if (results[1] && results[1].status === 'fulfilled') daily = results[1].value;
    } catch (error) { /* 降级 */ }

    const now = new Date();
    const stamp = pad(now.getHours()) + ':' + pad(now.getMinutes());
    const gotCats = !!(cats && cats.length);
    const gotDaily = !!(daily && daily.length);

    if (!gotCats && !gotDaily) {
      self.setData({ syncing: false, syncLabel: '同步失败 · 点此重试' });
      self.showToast(preview ? '预览卡联网失败，仍展示内置精选' : '未能连接必应，当前展示内置精选', 2400);
      return;
    }
    if (gotCats) {
      self._catCache = {};
      self._buildCategories();
    }
    if (gotDaily) {
      const result = await bing.getWallpapers();
      self._renderWallpapers(result);
    }
    self.setData({ syncing: false, syncLabel: '已同步 ' + stamp });
    const parts = [];
    if (gotDaily) parts.push('今日壁纸已更新');
    if (gotCats) parts.push(cats.length + ' 个主题板块');
    /* 预览卡分类无法实时：如实告知，避免用户误以为分类也更新了 */
    let msg = '已更新 ' + parts.join(' · ');
    if (preview) msg += '（分类需真机联网）';
    self.showToast(msg, 2400);
  },
  onOpenCategory: async function (e) {
    const id = e.currentTarget.dataset.id;
    const cat = bing.categoryById(id);
    if (!cat) return;
    const cached = (this._catCache || {})[id];
    if (cached && cached.length) { this.openViewer(cached, 0); return; }

    /* 先用快照秒开，后台再换实时图（用户不必等待网络） */
    const openItems = function (self, items, label) {
      if (!items.length) { self.showToast('「' + cat.name + '」暂无壁纸'); return; }
      self._catCache = self._catCache || {};
      self._catCache[id] = items;
      self._register(items);
      self.openViewer(items, 0);
      if (label) self.showToast(label, 1500);
    };
    const snapshotItems = bing.spotlight(cat, false) || [];

    // 实时优先：拿得到就用必应当下真实轮播图覆盖，拿不到就用快照
    try {
      const live = await bing.spotlightLive(cat);
      if (live && live.length) {
        openItems(this, live, '「' + cat.name + '」已更新');
        return;
      }
    } catch (error) { /* 降级快照 */ }
    openItems(this, snapshotItems);
  },

  /* ---------------- 我的页 ---------------- */
  refreshMine: function () {
    const list = this.data.mineTab === 'favorites' ? store.favorites() : store.downloads();
    this.setData({ mineList: list.map(this._decorateCard.bind(this)) });
  },
  onMineTab: function (e) { this._setMineTab(e.currentTarget.dataset.tab); },
  _setMineTab: function (name) {
    const tab = name === 'downloads' ? 'downloads' : 'favorites';
    this.setData({ mineTab: tab, mineTabIndex: tab === 'downloads' ? 1 : 0 });
    this.refreshMine();
  },

  /* ---------------- 操作控件滑块（与底部导航同款交互） ---------------- */
  /* 按下：按触点换算落在哪一格，拖动时高光从这一格开始跟手 */
  onBarPillStart: function (e) {
    const ds = e.currentTarget.dataset;
    const count = Number(ds.count) || 2;
    const W = this.data.sys.windowWidth || 375;
    const insetPx = W * (Number(ds.inset) || 0) / 750;
    const padPx = W * (Number(ds.pad) || 0) / 750;
    const cellW = (W - insetPx * 2 - padPx * 2) / count;
    const t = (e.touches && e.touches[0]) ? e.touches[0] : null;
    const x = t ? t.clientX : (insetPx + padPx);
    let index = Math.floor((x - insetPx - padPx) / cellW);
    index = Math.max(0, Math.min(count - 1, index));
    this._bar = {
      name: ds.bar || '', count: count, from: index, to: index,
      cellW: cellW, x0: x, moved: false
    };
    const patch = { barDragging: true, barName: ds.bar || '' };
    /* 确认框没有「已选中项」：按住哪格，滑块就先落到哪格，再跟手拖 */
    if (ds.bar === 'confirm') patch.confirmIndex = index;
    this.setData(patch);
  },
  onBarPillMove: function (e) {
    const d = this._bar;
    if (!d || !e.touches || !e.touches[0]) return;
    const dx = e.touches[0].clientX - d.x0;
    if (!d.moved && Math.abs(dx) > 6) {
      d.moved = true;
      // 一旦开始拖动就屏蔽随后的 tap，避免松手时又触发一次
      this._barSuppressTap = Date.now();
    }
    if (!d.moved) return;
    // 跟手位移限制在首尾格之间，与底部导航一致
    let next = Math.max(-d.from * d.cellW, Math.min((d.count - 1 - d.from) * d.cellW, dx));
    let to = Math.round((d.from * d.cellW + next) / d.cellW);
    to = Math.max(0, Math.min(d.count - 1, to));
    d.to = to;
    this.setData({ barDragX: next, barHover: to });
  },
  onBarPillEnd: function () {
    const d = this._bar;
    this._bar = null;
    const moved = !!(d && d.moved);
    this.setData({ barDragging: false, barDragX: 0, barHover: -1 });
    if (!moved) return;
    this._barSuppressTap = Date.now();
    if (d.to !== d.from) this._fireBarAction(d.name, d.to);
  },
  /* 点击格子：执行动作，滑块平滑移过去 */
  onBarTap: function (e) {
    if (Date.now() - (this._barSuppressTap || 0) < 320) return;
    const ds = e.currentTarget.dataset;
    this.setData({ barDragX: 0, barDragging: false, barHover: -1 });
    this._fireBarAction(ds.bar || '', Number(ds.index) || 0);
  },
  _fireBarAction: function (name, index) {
    if (name === 'mine') { this._setMineTab(index === 1 ? 'downloads' : 'favorites'); return; }
    if (name === 'confirm') {
      if (index === 0) this._confirmCancel();
      else this._confirmOk();
      return;
    }
    if (name !== 'viewer') return;
    if (index === 0) this.onViewerInfo();
    else if (index === 1) this.onViewerDownload();
    else this.onViewerFav();
  },
  onGoExplore: function () { this.switchPage(0); },
  onRemoveMine: function (e) {
    const id = e.currentTarget.dataset.id;
    if (this.data.mineTab === 'favorites') store.removeFavorite(id);
    else store.removeDownload(id);
    this.refreshMine();
    this.showToast('已移除');
  },

  /* ---------------- 页面切换 + 悬浮导航（水珠拖动） ---------------- */
  switchPage: function (index, opts) {
    if (index < 0 || index > 2) return;
    const names = ['recommend', 'category', 'mine'];
    const name = names[index];
    const patch = { page: name, activeIndex: index, dragX: 0, tabHover: -1 };
    /* 拖动松手切页时，同一次 setData 关掉拖动态，避免滑块先弹回再走过去 */
    if (opts && opts.dragging !== undefined) patch.dragging = !!opts.dragging;
    this.setData(patch);
    if (name === 'mine') this.refreshMine();
    if (name === 'category' && this.data.syncLabel === '同步中') {
      const self = this;
      setTimeout(function () { self.setData({ syncLabel: '点此同步' }); }, 900);
    }
  },
  onTabTap: function (e) {
    /* 触摸结束已经处理过切换，拖动后的余波 tap 不能再触发一次 */
    if (Date.now() - (this._tabSuppressTap || 0) < 320) return;
    this.switchPage(Number(e.currentTarget.dataset.index));
  },
  /* 底部导航：整条栏接管触摸，与查看页操作栏同一套「按住即落位 + 跟手拖 + 松手执行」手势。
     以前 touch 绑在 pill 内的 .pill-hit 上，但 .tab-indicator 是 pointer-events:none、
     .tab 又以 z-index:5 盖满整条栏，那一小块永远收不到触点，所以只能点不能拖。 */
  _tabGeo: function () {
    /* .tabbar: left/right 32rpx；padding 0 var(--glass-pad)=7px；三格均分 */
    const W = this.data.sys.windowWidth || 375;
    const side = W * 32 / 750;
    const pad = 7;
    return { side: side, pad: pad, tabW: Math.max(1, (W - side * 2 - pad * 2) / 3) };
  },
  onTabTouchStart: function (e) {
    const t = e.touches && e.touches[0];
    if (!t) return;
    const geo = this._tabGeo();
    const x = t.clientX - geo.side - geo.pad;
    let press = Math.floor(x / geo.tabW);
    press = Math.max(0, Math.min(2, press));
    const from = this.data.activeIndex;
    this._tab = {
      from: from, press: press, to: press, x0: t.clientX, y0: t.clientY,
      tabW: geo.tabW, moved: false, cancel: false
    };
    /* 按住哪格滑块就先落到哪格，再跟手；拖动过程关掉过渡 */
    this.setData({
      dragging: true,
      tabHover: press,
      dragX: (press - from) * geo.tabW
    });
  },
  onTabTouchMove: function (e) {
    const d = this._tab;
    const t = e.touches && e.touches[0];
    if (!d || !t) return;
    const dx = t.clientX - d.x0;
    const dy = t.clientY - d.y0;
    if (!d.moved) {
      /* 明显是纵向滑动（在导航上滑页面）就不算拖滑块，松手也不切页 */
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) d.cancel = true;
      if (Math.abs(dx) > 6) {
        d.moved = true;
        d.cancel = false;
        this._tabSuppressTap = Date.now();
      }
    }
    if (!d.moved) return;
    const base = (d.press - d.from) * d.tabW;
    let next = base + dx;
    next = Math.max(-d.from * d.tabW, Math.min((2 - d.from) * d.tabW, next));
    let to = Math.round((d.from * d.tabW + next) / d.tabW);
    to = Math.max(0, Math.min(2, to));
    d.to = to;
    this.setData({ dragX: next, tabHover: to });
  },
  onTabTouchEnd: function () {
    const d = this._tab;
    this._tab = null;
    if (!d) { this.setData({ dragging: false, dragX: 0, tabHover: -1 }); return; }
    this._tabSuppressTap = Date.now();
    const target = d.cancel ? this.data.activeIndex : (d.moved ? d.to : d.press);
    if (target !== this.data.activeIndex) {
      this.switchPage(target, { dragging: false });
      return;
    }
    this.setData({ dragging: false, dragX: 0, tabHover: -1 });
  },

  /* ---------------- 全屏预览 ---------------- */
  _register: function (items) {
    const reg = this._registry;
    (items || []).forEach(function (item) { if (item && item.id) reg[item.id] = item; });
  },
  _registeredList: function () {
    const self = this;
    return Object.keys(this._registry).map(function (k) { return self._registry[k]; });
  },
  openViewer: function (items, index) {
    if (!items || !items.length) return;
    this._register(items);
    const idx = Math.max(0, Math.min(index, items.length - 1));
    this._clearViewerTimers();
    this.setData({
      viewerOpen: true, viewerItems: items, viewerIndex: idx, chromeHidden: false, infoPanel: false,
      viewerDragX: 0, viewerDragY: 0, viewerAnim: false, viewerActIndex: 0
    });
    this._renderViewer(idx);
  },
  _clearViewerTimers: function () {
    clearTimeout(this._stepTimer);
    clearTimeout(this._stepTimer2);
    clearTimeout(this._returnTimer);
    clearTimeout(this._dragTimer);
  },
  _renderViewer: function (idx) {
    const items = this.data.viewerItems;
    const item = items[idx];
    if (!item) return;
    // 预览环境外链被拦截，直接用内嵌缩略图；真机优先高清外链，加载失败后 onViewerError 降级到 thumb
    const displaySrc = bing.isPreviewEnv && bing.isPreviewEnv()
      ? (item.thumb || item.origin || item.full || item.raw)
      : (item.origin || item.full || item.thumb || item.raw);
    const fav = store.isFavorite(item.id);
    this.setData({
      viewerItem: Object.assign({}, item, { _display: displaySrc }),
      viewerCounter: (idx + 1) + ' / ' + items.length,
      viewerCaption: item.title,
      viewerSub: item.copyright || item.subtitle || '高清精选',
      viewerFav: fav,
      viewerLoading: true,
      sourceLink: item.link || 'https://www.bing.com/',
      infoText: [
        '标题：' + item.title,
        '来源：' + (item.source === 'spot' ? ((item._catName || '主题精选') + ' · 必应 Spotlight') : '必应每日壁纸') + (item.dateText ? ' · ' + item.dateText : ''),
        item.dateNote ? '日期说明：' + item.dateNote : '',
        item.copyright ? '版权：' + item.copyright : '',
        item.w ? ('尺寸：' + item.w + ' × ' + item.h + (item.bytes ? ' · 文件大小：' + fmtBytes(item.bytes) : '')) : ''
      ].filter(Boolean).join('\n'),
      viewerTransform: 'translate(0px,0px) scale(1)',
      viewerAnim: false
    });
    this._gesture = null;
    this.showLoadingToast('🎐 高清大图加载中…');
  },
  onViewerLoaded: function () { this.setData({ viewerLoading: false }); this.hideLoadingToast(); },
  onViewerError: function () {
    const item = this.data.viewerItem;
    // 外链加载失败：优先降级到当前这张图的内嵌缩略图，再退到任意兜底图，保证当前张有画面
    const fallback = (item && item.thumb) || (bing.fallbackPicture ? bing.fallbackPicture() : '');
    if (item && fallback && item._display !== fallback) {
      const next = Object.assign({}, item, { _display: fallback });
      const items = this.data.viewerItems.slice();
      if (this.data.viewerIndex < items.length) items[this.data.viewerIndex] = next;
      this.setData({ viewerItem: next, viewerItems: items, viewerLoading: false });
    } else {
      this.setData({ viewerLoading: false });
      this.hideLoadingToast();
      this.showToast('图片加载失败，请检查网络');
    }
  },
  /* 关闭预览 */
  closeViewer: function () {
    this._clearViewerTimers();
    this._gesture = null;
    this.hideLoadingToast();
    this.setData({
      viewerOpen: false, infoPanel: false, chromeHidden: false,
      viewerDragX: 0, viewerDragY: 0, viewerAnim: false,
      viewerActIndex: 0, barDragX: 0, barDragging: false, barHover: -1
    });
  },
  /* 假页容器的返回回调：右侧滑手势、安卓物理返回键、navigateBack 都会走这里，
     只关闭预览层，不再直接退出小程序 */
  onViewerBackLeave: function () {
    this._clearViewerTimers();
    this._gesture = null;
    this.hideLoadingToast();
    this.setData({
      viewerOpen: false, infoPanel: false, chromeHidden: false,
      viewerDragX: 0, viewerDragY: 0, viewerAnim: false,
      viewerActIndex: 0, barDragX: 0, barDragging: false, barHover: -1
    });
  },
  onViewerFav: function () {
    const item = this.data.viewerItem;
    if (!item) return;
    const active = store.toggleFavorite(item);
    this.setData({ viewerFav: active, viewerActIndex: 2 });
    this.refreshMine();
    this.showToast(active ? '已加入收藏' : '已取消收藏');
  },
  onViewerDownload: function () {
    const item = this.data.viewerItem;
    if (!item) return;
    this.setData({ viewerActIndex: 1 });
    this.downloadItem(item);
  },
  onViewerInfo: function () { this.setData({ infoPanel: !this.data.infoPanel, viewerActIndex: 0 }); },

  /* 左右切图：不循环，滑到首/末再往外滑就是「返回」 */
  stepViewer: function (delta) {
    const total = this.data.viewerItems.length;
    const idx = this.data.viewerIndex;
    const next = idx + delta;
    if (!delta || next < 0 || next > total - 1) return false;
    const w = this.data.sys.windowWidth || 375;
    const self = this;
    this._clearViewerTimers();
    // 旧图顺着手势方向滑出
    this.setData({ viewerAnim: true, viewerDragY: 0, viewerDragX: -delta * w * 0.62 });
    this._stepTimer = setTimeout(function () {
      // 新图从另一侧滑入
      self.setData({ viewerIndex: next, viewerAnim: false, viewerDragX: delta * w * 0.3, viewerDragY: 0 });
      self._renderViewer(next);
      self._stepTimer2 = setTimeout(function () {
        self.setData({ viewerAnim: true, viewerDragX: 0 });
        // 滑入结束后关掉过渡，避免后续拖动/缩放被动画拖住
        self._dragTimer = setTimeout(function () { self.setData({ viewerAnim: false }); }, 240);
      }, 20);
    }, 130);
    return true;
  },
  /* 手势返回：把当前图顺着手指甩出屏幕，再收起预览层 */
  _swipeReturn: function (dir) {
    const w = this.data.sys.windowWidth || 375;
    const self = this;
    this._clearViewerTimers();
    this.setData({ viewerAnim: true, viewerDragY: 0, viewerDragX: dir * w, chromeHidden: true });
    this._returnTimer = setTimeout(function () { self.closeViewer(); }, 190);
  },
  /* 松手但没到切图阈值：回弹到原位 */
  _settleDrag: function () {
    if (!this.data.viewerDragX && !this.data.viewerDragY) return;
    const self = this;
    this.setData({ viewerAnim: true, viewerDragX: 0, viewerDragY: 0 });
    clearTimeout(this._dragTimer);
    this._dragTimer = setTimeout(function () { self.setData({ viewerAnim: false }); }, 240);
  },

  _applyZoom: function () {
    const g = this._gesture;
    if (!g) return;
    this.setData({ viewerTransform: 'translate(' + g.x.toFixed(1) + 'px,' + g.y.toFixed(1) + 'px) scale(' + g.scale.toFixed(3) + ')' });
  },
  _dist: function (a, b) { return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); },
  _clamp: function (v, min, max) { return Math.max(min, Math.min(max, v)); },

  onViewerTouchStart: function (e) {
    const ts = e.touches;
    const g = this._gesture || { scale: 1, x: 0, y: 0, mode: '', startX: 0, startY: 0, baseX: 0, baseY: 0, startDist: 0, startScale: 1, moved: false };
    g.touches = ts; g.moved = false;
    clearTimeout(this._longPressTimer);
    // 上一次过渡还没走完就按下：直接停住，保证下一次拖动跟手
    if (this.data.viewerAnim) this.setData({ viewerAnim: false });
    if (ts.length === 1) {
      g.mode = 'single'; g.startX = ts[0].clientX; g.startY = ts[0].clientY;
      g.baseX = g.x; g.baseY = g.y;
      const self = this;
      this._longPressTimer = setTimeout(function () {
        if (!g.moved) self.showToast('点下方「下载壁纸」保存高清原图', 2400);
      }, 600);
    } else if (ts.length === 2) {
      g.mode = 'pinch'; g.startDist = this._dist(ts[0], ts[1]); g.startScale = g.scale;
      g.baseX = g.x; g.baseY = g.y;
    }
    this._gesture = g;
  },
  onViewerTouchMove: function (e) {
    const g = this._gesture;
    if (!g) return;
    const ts = e.touches; g.touches = ts;
    if (ts.length === 1 && g.mode === 'single') {
      const dx = ts[0].clientX - g.startX, dy = ts[0].clientY - g.startY;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) { g.moved = true; clearTimeout(this._longPressTimer); }
      if (g.scale > 1.01) {
        const w = this.data.sys.windowWidth, h = this.data.sys.windowHeight;
        const maxX = w * (g.scale - 1) / 2, maxY = h * (g.scale - 1) / 2;
        g.x = this._clamp(g.baseX + dx, -maxX, maxX);
        g.y = this._clamp(g.baseY + dy, -maxY, maxY);
        this._applyZoom();
      } else {
        // 已经到第一张/最后一张还在往外拖：加阻尼，暗示松手就返回
        const total = this.data.viewerItems.length;
        const idx = this.data.viewerIndex;
        const atEdge = (dx > 0 && idx <= 0) || (dx < 0 && idx >= total - 1);
        this.setData({ viewerDragX: atEdge ? dx * 0.62 : dx, viewerDragY: dy * 0.2 });
      }
    } else if (ts.length === 2 && g.mode === 'pinch') {
      g.moved = true; clearTimeout(this._longPressTimer);
      const dist = this._dist(ts[0], ts[1]);
      let next = this._clamp(g.startScale * (dist / (g.startDist || 1)), 1, 4);
      const ratio = next / (g.startScale || 1);
      g.scale = next;
      if (next <= 1.01) { g.x = 0; g.y = 0; g.scale = 1; }
      else { g.x = g.baseX * ratio; g.y = g.baseY * ratio; }
      this._applyZoom();
    }
  },
  onViewerTouchEnd: function (e) {
    const g = this._gesture;
    clearTimeout(this._longPressTimer);
    if (!g) return;
    const dx = g.touches && g.touches[0] ? g.touches[0].clientX - g.startX : 0;
    const dy = g.touches && g.touches[0] ? g.touches[0].clientY - g.startY : 0;
    if (g.mode === 'pinch') {
      if (g.scale < 1.02) { g.scale = 1; g.x = 0; g.y = 0; this._applyZoom(); }
      g.mode = ''; return;
    }
    if (g.mode !== 'single') return;
    const now = Date.now();
    if (!g.moved) {
      if (now - this._lastTap < 300) {
        g.scale = g.scale > 1.01 ? 1 : 2;
        if (g.scale === 1) { g.x = 0; g.y = 0; }
        this._applyZoom(); this._lastTap = 0;
      } else {
        this._lastTap = now;
        this.setData({ chromeHidden: !this.data.chromeHidden });
      }
    } else if (g.scale <= 1.01) {
      const threshold = Math.max(42, (this.data.sys.windowWidth || 375) * 0.13);
      if (Math.abs(dx) > threshold && Math.abs(dx) > Math.abs(dy)) {
        const total = this.data.viewerItems.length;
        const idx = this.data.viewerIndex;
        if (dx < 0) {
          if (idx < total - 1) this.stepViewer(1);   // 左滑：下一张
          else this._swipeReturn(-1);                // 已是最后一张：左滑返回
        } else {
          if (idx > 0) this.stepViewer(-1);          // 右滑：上一张
          else this._swipeReturn(1);                 // 已是第一张：右滑返回
        }
      } else {
        this._settleDrag();
      }
    } else {
      this._settleDrag();
    }
    g.mode = '';
  },
  /* 长按改为 image 的 show-menu-by-longpress，走微信原生「保存图片」，
     不受小程序 downloadFile 域名限制 —— 这是查看页里最短的存原图路径。 */

  /* ---------------- 收藏 / 下载 ---------------- */
  onCardFav: function (e) {
    const id = e.currentTarget.dataset.id;
    const item = this._registry[id] || this._findInLists(id);
    if (!item) { this.showToast('这张壁纸已失效，请刷新后重试'); return; }
    const active = store.toggleFavorite(item);
    this.refreshMine();
    this._updateFavIcons(id, active);
    this.showToast(active ? '已加入收藏' : '已取消收藏');
  },
  _findInLists: function (id) {
    const all = [].concat(this.data.hero ? [this.data.hero] : [], this.data.recent, this.data.mineList);
    return all.find(function (x) { return x && x.id === id; }) || null;
  },
  _updateFavIcons: function (id, active) {
    const patch = {};
    const decor = { _favIcon: active ? icons.heart.solidRed : icons.heart.white, _fav: active };
    // 用数组路径只更新命中的卡片，避免把整个 recent（含已加载的全部 base64）重新 setData 超体积
    ['recent', 'mineList'].forEach(function (key) {
      const list = this.data[key] || [];
      for (let i = 0; i < list.length; i += 1) {
        if (list[i] && list[i].id === id) patch[key + '[' + i + ']'] = Object.assign({}, list[i], decor);
      }
    }.bind(this));
    // 同步内存池，避免触底加载时用旧状态覆盖
    (this._recentPool || []).forEach(function (x, i) {
      if (x && x.id === id) this._recentPool[i] = Object.assign({}, x, decor);
    }.bind(this));
    if (this.data.hero && this.data.hero.id === id) patch.hero = Object.assign({}, this.data.hero, decor);
    this.setData(patch);
  },
  _decorateCard: function (item) {
    const fav = store.isFavorite(item.id);
    return Object.assign({}, item, {
      _fav: fav,
      _favIcon: fav ? icons.heart.solidRed : icons.heart.white,
      _label: (item.source === 'bing' && item.dateText) ? item.dateText : (item.subtitle || '高清精选'),
      _source: (item.source === 'bing' || item.source === 'spot') ? 'HD' : '',
      _imgLoaded: false
    });
  },

  /* ---------------- 下载原图 ----------------
   * 旧实现：真机 wx.downloadFile 常被「downloadFile 合法域名」拦掉，失败后兜底保存
   * 内嵌的 480×800 裁剪缩略图 —— 相册里那张又糊又被裁成 9:16 的图就是这么来的。
   * 现在两条通道都试，拿不到原图就明确报错，绝不再用压缩图顶替：
   *   1) downloadFile：成功即原图字节，最保真；
   *   2) getImageInfo：走 <image> 同一条图片加载通道，不受 downloadFile 域名白名单限制。 */
  _downloadToPath: function (url) {
    return new Promise(function (resolve, reject) {
      let settled = false;
      let task = null;
      const timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        try { if (task && task.abort) task.abort(); } catch (error) { /* 忽略 */ }
        reject(new Error('download timeout'));
      }, 18000);
      const finish = function (fn, value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      };
      try {
        task = wx.downloadFile({
          url: url,
          success: function (res) {
            if (res.statusCode === 200 && res.tempFilePath) finish(resolve, res.tempFilePath);
            else finish(reject, new Error('http ' + res.statusCode));
          },
          fail: function (error) { finish(reject, error); }
        });
      } catch (error) { finish(reject, error); }
    });
  },
  _fileSize: function (path) {
    return new Promise(function (resolve) {
      try {
        wx.getFileSystemManager().stat({
          path: path,
          success: function (r) { resolve((r && r.stats && r.stats.size) || 0); },
          fail: function () { resolve(0); }
        });
      } catch (error) { resolve(0); }
    });
  },
  /* 读文件头两字节确认是 JPEG，避免把错误页当成图片存进相册 */
  _isJpeg: function (path) {
    return new Promise(function (resolve) {
      try {
        wx.getFileSystemManager().readFile({
          filePath: path, position: 0, length: 2, encoding: 'hex',
          success: function (r) { resolve(/^ffd8/i.test(String((r && r.data) || ''))); },
          fail: function () { resolve(true); }
        });
      } catch (error) { resolve(true); }
    });
  },
  _imageToPath: function (url) {
    return new Promise(function (resolve, reject) {
      wx.getImageInfo({
        src: url,
        success: function (r) { (r && r.path) ? resolve(r) : reject(new Error('no path')); },
        fail: reject
      });
    });
  },
  /* 读本地文件的真实字节数与像素尺寸 */
  _inspect: async function (path) {
    const out = { path: path, size: 0, width: 0, height: 0 };
    try { out.size = await this._fileSize(path); } catch (error) { /* 忽略 */ }
    try {
      const info = await this._imageToPath(path);
      out.width = Number(info.width) || 0;
      out.height = Number(info.height) || 0;
    } catch (error) { /* 忽略 */ }
    return out;
  },
  /* 一个 URL 的两条取图通道：downloadFile 优先；不达标再走 getImageInfo（image 通道）。
     只有确认是原图的结果才会返回，小图/裁剪图一律当失败处理。 */
  _fetchOriginal: async function (url, isOriginal) {
    const accept = function (info) {
      if (!info || !info.path) return null;
      if (isOriginal && !isOriginal(info)) return null;
      return info;
    };
    try {
      const p = await this._downloadToPath(url);
      if (await this._isJpeg(p)) {
        const info = await this._inspect(p);
        if (info.size > 0) {
          const ok = accept(info);
          if (ok) return ok;
        }
      }
    } catch (error) { /* 落到 image 通道 */ }
    try {
      const r = await this._imageToPath(url);
      const info = await this._inspect(r.path);
      info.width = info.width || Number(r.width) || 0;
      info.height = info.height || Number(r.height) || 0;
      return accept(info);
    } catch (error) { return null; }
  },
  downloadItem: async function (item) {
    const self = this;
    if (!item) return;
    /* 候选按清晰度从高到低：raw 是 UHD 原图，origin 就是你在预览里看到的那张。
       不放 full / thumb —— 它们是按手机比例裁过的竖版，存下来就不是原图了。 */
    const candidates = [];
    ['raw', 'origin'].forEach(function (key) {
      const u = item[key];
      if (u && String(u).indexOf('http') === 0 && candidates.indexOf(u) < 0) candidates.push(u);
    });
    if (!candidates.length) { this.showToast('这张图暂时没有可下载的原图', 2200); return; }
    this.showToast('正在保存原图…', 20000);

    const needW = Number(item.w) || 0;
    const expect = Number(item.bytes) || 0;
    /* 比原图体积小一截或像素明显不够的，都不算原图（缩略图只有 20~60KB / 480×800） */
    const minBytes = expect ? Math.max(80 * 1024, Math.floor(expect * 0.3)) : 0;
    const isOriginal = function (info) {
      if (needW && info.width && info.width < needW * 0.8) return false;
      if (minBytes && info.size && info.size < minBytes) return false;
      return true;
    };

    let best = null;
    let bestArea = 0;
    for (let i = 0; i < candidates.length; i += 1) {
      const got = await this._fetchOriginal(candidates[i], isOriginal);
      if (!got) continue;
      const area = (Number(got.width) || 0) * (Number(got.height) || 0);
      if (!best || area > bestArea || (area === bestArea && got.size > best.size)) { best = got; bestArea = area; }
      break;   /* _fetchOriginal 只返回达标结果，第一个达标的就是最清晰的候选 */
    }

    if (!best || !best.path) {
      /* 直连被网络限制：不再弹窗打断，一步跳到微信原图界面，长按「保存图片」即存相册。
         只给一张 candidates[0]（raw，UHD 最高码率），避免出现 1/2 让人猜哪张最清晰。 */
      const bestUrl = candidates[0];
      console.warn('[download] 原图获取失败：' + candidates.join(' , '));
      this.hideToast();
      wx.previewImage({
        current: bestUrl,
        urls: [bestUrl],
        fail: function () { self.showToast('原图界面打开失败，请稍后重试', 2400); }
      });
      return;
    }

    try {
      await new Promise(function (resolve, reject) {
        wx.saveImageToPhotosAlbum({ filePath: best.path, success: resolve, fail: reject });
      });
      store.addDownload(item);
      self.refreshMine();
      const dim = (best.width && best.height) ? (best.width + '×' + best.height) : (item.w && item.h ? item.w + '×' + item.h : '');
      self.showToast('已保存原图' + (dim ? ' ' + dim : '') + ' 到相册', 2600);
    } catch (error) {
      store.addDownload(item);
      self.refreshMine();
      const msg = String((error && error.errMsg) || '');
      if (msg.indexOf('auth deny') >= 0 || msg.indexOf('authorize') >= 0) {
        self.showConfirm('需要相册权限', '请在设置中允许保存到相册后重试。', '去设置', false).then(function (ok) {
          if (ok) wx.openSetting();
        });
      } else {
        self.showToast('保存失败，下载记录已保留');
      }
    }
  },
  onHeroFav: function (e) { this.onCardFav(e); },
  onHeroDownload: function (e) {
    const id = e.currentTarget.dataset.id;
    const item = this._registry[id] || this._findInLists(id);
    if (item) this.downloadItem(item);
  },
  onCardTap: function (e) {
    const id = e.currentTarget.dataset.id;
    const scope = e.currentTarget.dataset.scope;
    const listMap = { hero: this.data.hero ? [this.data.hero] : [], recent: this.data.recent, mine: this.data.mineList };
    const list = listMap[scope] || [];
    const idx = list.findIndex(function (x) { return x && x.id === id; });
    if (idx >= 0) this.openViewer(list, idx);
  },

  /* ---------------- 设置抽屉 ---------------- */
  onOpenSettings: function () { this.setData({ settingsOpen: true }); },
  onCloseSettings: function () { this.setData({ settingsOpen: false }); },
  onClearDownloads: function () {
    const self = this;
    this.onCloseSettings();
    this.showConfirm('清空下载记录', '仅清除应用内的记录，不会删除已保存到相册的图片。', '清空', false).then(function (ok) {
      if (ok) { store.clearDownloads(); self.refreshMine(); self.showToast('下载记录已清空'); }
    });
  },
  onAbout: function () {
    this.onCloseSettings();
    this.showConfirm('关于拾光壁纸',
      '壁纸图片来自必应官方图源：每日壁纸使用 UHD 4K 原图（3840×2160，单张约 3.5MB），主题板块使用必应 Spotlight 最高码率原图（最高 3840×2160，单张最高约 4MB）。收藏与下载记录支持云同步。壁纸版权归原作者所有，仅供个人欣赏。',
      '知道了', true);
  },

  /* ---------------- 通用：Toast / 确认框 ---------------- */
  showToast: function (text, duration) {
    clearTimeout(this._loadingToastFallback); // 普通提示接管，撤销加载提示的兜底定时器，避免串扰
    this.setData({ toastText: text, toastVisible: true });
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(function () { this.setData({ toastVisible: false }); }.bind(this), duration || 2200);
  },
  /* 收起悬浮提示（"正在保存原图…"这类长时提示要在流程结束时主动撤掉） */
  hideToast: function () {
    clearTimeout(this._toastTimer);
    this.setData({ toastVisible: false });
  },
  /* 可爱风格「加载中」悬浮提示：显示后自动消失；加载完成可主动收起。
   * 保证最短显示 700ms（内嵌图/缓存图瞬间加载时也看得见），6 秒兜底消失（防加载事件丢失时一直挂着）。 */
  showLoadingToast: function (text) {
    this._loadingToastStart = Date.now();
    this.setData({ toastText: text, toastVisible: true });
    clearTimeout(this._toastTimer);
    clearTimeout(this._loadingToastFallback);
    const self = this;
    this._loadingToastFallback = setTimeout(function () { self.setData({ toastVisible: false }); }, 6000);
  },
  hideLoadingToast: function () {
    clearTimeout(this._loadingToastFallback);
    const elapsed = Date.now() - (this._loadingToastStart || 0);
    const self = this;
    clearTimeout(this._toastTimer);
    if (elapsed < 700) {
      this._toastTimer = setTimeout(function () { self.setData({ toastVisible: false }); }, 700 - elapsed);
    } else {
      this.setData({ toastVisible: false });
    }
  },
  showConfirm: function (title, desc, okText, single) {
    const self = this;
    return new Promise(function (resolve) {
      self._confirmResolve = resolve;
      self.setData({
        confirmOpen: true, confirmTitle: title, confirmDesc: desc,
        confirmOkText: okText || '确定', confirmSingle: !!single,
        confirmDark: !!self.data.viewerOpen,
        confirmIndex: single ? 0 : 1,
        barDragging: false, barDragX: 0, barHover: -1, barName: ''
      });
    });
  },
  _confirmClose: function () {
    this.setData({
      confirmOpen: false, confirmIndex: 1, confirmDark: false,
      barDragging: false, barDragX: 0, barHover: -1, barName: ''
    });
  },
  _confirmOk: function () {
    this._confirmClose();
    if (this._confirmResolve) { this._confirmResolve(true); this._confirmResolve = null; }
  },
  _confirmCancel: function () {
    this._confirmClose();
    if (this._confirmResolve) { this._confirmResolve(false); this._confirmResolve = null; }
  }
});
