/* 拾光壁纸 · 小程序入口
 * 单页面架构：三页切换 / 悬浮玻璃导航 / 全屏预览 / 设置抽屉 均在 pages/index 内。
 * 云端：自动微信登录（静默）+ 收藏/下载每次操作自动同步 + 手动同步，换设备同一微信账号可见。 */
function isPreviewEnv() {
  try { return typeof window !== 'undefined' && typeof document !== 'undefined'; }
  catch (e) { return false; }
}

const AppIns = App({
  globalData: {
    statusBarHeight: 20,
    navBarHeight: 44,
    safeBottom: 0,
    windowWidth: 375,
    windowHeight: 667,
    capsule: null,
    isPreview: isPreviewEnv()
  },

  onLaunch: function () {
    try {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      this.globalData.statusBarHeight = info.statusBarHeight || 20;
      this.globalData.windowWidth = info.windowWidth || 375;
      this.globalData.windowHeight = info.windowHeight || 667;
      this.globalData.safeBottom = info.screenHeight && info.safeArea
        ? Math.max(0, info.screenHeight - info.safeArea.bottom) : 0;
    } catch (error) {
      const info = wx.getSystemInfoSync();
      this.globalData.statusBarHeight = info.statusBarHeight || 20;
      this.globalData.safeBottom = info.screenHeight && info.safeArea
        ? Math.max(0, info.screenHeight - info.safeArea.bottom) : 0;
    }
    // 获取右上角胶囊按钮位置，用于把设置入口放到它左侧并垂直对齐
    try {
      if (wx.getMenuButtonBoundingClientRect) {
        this.globalData.capsule = wx.getMenuButtonBoundingClientRect();
      }
    } catch (error) {
      this.globalData.capsule = null;
    }
    // 自动静默登录（预览环境跳过——H5 预览没有真实 wx.login）
    if (!this.globalData.isPreview) this.signIn();
  },

  /* 惰性获取云客户端，避免预览环境加载 SDK 时报错 */
  getCloud: function () {
    if (!this._cloud) this._cloud = require('./utils/cloud').cloud;
    return this._cloud;
  },

  /* 会话：只取一次，登录成功后重置以便拿到最新态 */
  ensureSession: function () {
    if (!this.sessionPromise) this.sessionPromise = this.getCloud().auth.getSession();
    return this.sessionPromise;
  },
  resetSession: function () { this.sessionPromise = null; },

  /* 微信登录：code 换取 WorkBuddy 会话；同一微信账号换设备可见同一份收藏/下载 */
  signIn: function () {
    if (this.globalData.isPreview) return Promise.resolve(false);
    if (this.signingIn) return this.signingIn;
    const app = this;
    this.signingIn = new Promise(function (resolve) {
      try {
        wx.login({
          success: function (res) {
            if (!res.code) { resolve(false); return; }
            let appid = '';
            try { appid = wx.getAccountInfoSync().miniProgram.appId; } catch (e) {}
            app.getCloud().auth.signInWithWechat(res.code, appid).then(function (result) {
              resolve(!!(result && result.data && !result.error));
            }).catch(function () { resolve(false); });
          },
          fail: function () { resolve(false); }
        });
      } catch (e) { resolve(false); }
    }).then(function (ok) {
      app.resetSession();
      app.signingIn = null;
      app.globalData.loggedIn = !!ok;
      return ok;
    });
    return this.signingIn;
  }
});
