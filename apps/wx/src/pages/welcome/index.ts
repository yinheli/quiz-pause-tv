import { APP_COPY } from "../../core/copy";
import { errorText } from "../../core/errors";
import { api } from "../../utils/api";
import {
  getApiBase,
  getDevUserId,
  isLoggedIn,
  saveLogin,
  setApiBase,
  setDevUserId,
  updateSessionProfile,
} from "../../utils/session";

interface WelcomeData {
  loading: boolean;
  loadingText: string;
  toast: string;
  copy: typeof APP_COPY.welcome;
  privacyNote: string;
  devLoginNote: string;
  devSettingsTitle: string;
  devUserIdLabel: string;
  apiBaseLabel: string;
  showDev: boolean;
  devUserId: string;
  apiBase: string;
}

Page({
  data: {
    loading: false,
    loadingText: "登录中…",
    toast: "",
    copy: APP_COPY.welcome,
    privacyNote: APP_COPY.privacyNote,
    devLoginNote: APP_COPY.devLoginNote,
    devSettingsTitle: APP_COPY.devSettingsTitle,
    devUserIdLabel: APP_COPY.devUserIdLabel,
    apiBaseLabel: APP_COPY.apiBaseLabel,
    showDev: false,
    devUserId: "",
    apiBase: "",
  } as WelcomeData,

  toastTimer: null as ReturnType<typeof setTimeout> | null,
  resuming: false,

  onLoad() {
    this.setData({
      devUserId: getDevUserId(),
      apiBase: getApiBase(),
    });
  },

  onShow() {
    this.setData({
      devUserId: getDevUserId(),
      apiBase: getApiBase(),
    });
    if (isLoggedIn()) {
      void this.resumeSession();
    }
  },

  onUnload() {
    if (this.toastTimer) clearTimeout(this.toastTimer);
  },

  showToast(text: string) {
    if (!text) return;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.setData({ toast: text });
    this.toastTimer = setTimeout(() => {
      this.toastTimer = null;
      this.setData({ toast: "" });
    }, 3000);
  },

  async resumeSession() {
    if (this.resuming) return;
    this.resuming = true;
    this.setData({ loading: true, loadingText: "正在恢复登录…" });
    try {
      const me = await api.me();
      updateSessionProfile(me.parent, me.family);
      if (me.family) {
        wx.reLaunch({ url: "/pages/home/index" });
      } else {
        wx.reLaunch({ url: "/pages/create-family/index" });
      }
    } catch (error) {
      this.showToast(errorText(error));
    } finally {
      this.resuming = false;
      this.setData({ loading: false });
    }
  },

  onToggleDev() {
    this.setData({ showDev: !this.data.showDev });
  },

  onDevUserInput(event: WechatMiniprogram.Input) {
    this.setData({ devUserId: event.detail.value });
  },

  onApiBaseInput(event: WechatMiniprogram.Input) {
    this.setData({ apiBase: event.detail.value });
  },

  onSaveDev() {
    setDevUserId(this.data.devUserId);
    setApiBase(this.data.apiBase);
    this.setData({
      devUserId: getDevUserId(),
      apiBase: getApiBase(),
    });
    this.showToast("开发设置已保存");
  },

  async onLogin() {
    if (this.data.loading) return;
    setDevUserId(this.data.devUserId);
    setApiBase(this.data.apiBase);
    const devUserId = getDevUserId();
    this.setData({ loading: true, loadingText: "登录中…" });
    try {
      const response = await api.devLogin(devUserId);
      saveLogin(response);
      if (response.family) {
        wx.reLaunch({ url: "/pages/home/index" });
      } else {
        wx.reLaunch({ url: "/pages/create-family/index" });
      }
    } catch (error) {
      this.showToast(errorText(error));
    } finally {
      this.setData({ loading: false });
    }
  },
});
