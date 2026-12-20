import { APP_COPY } from "../../core/copy";
import { ApiError, apiErrorCode, errorText } from "../../core/errors";
import type { LoginResponse } from "../../core/types";
import { api } from "../../utils/api";
import {
  getDevUserId,
  isLoggedIn,
  openLandingForFamily,
  saveLogin,
  updateSessionProfile,
} from "../../utils/session";

interface WelcomeData {
  loading: boolean;
  loadingText: string;
  toast: string;
  copy: typeof APP_COPY.welcome;
  privacyNote: string;
}

function shouldFallbackToDevLogin(error: unknown): boolean {
  return !(error instanceof ApiError) || apiErrorCode(error) === "WX_NOT_CONFIGURED";
}

Page({
  data: {
    loading: false,
    loadingText: "登录中…",
    toast: "",
    copy: APP_COPY.welcome,
    privacyNote: APP_COPY.privacyNote,
  } as WelcomeData,

  toastTimer: null as ReturnType<typeof setTimeout> | null,
  resuming: false,
  autoResumed: false,

  onShow() {
    if (this.autoResumed) return;
    if (isLoggedIn()) {
      this.autoResumed = true;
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
      openLandingForFamily(me.family);
    } catch (error) {
      this.autoResumed = false;
      this.showToast(errorText(error));
    } finally {
      this.resuming = false;
      this.setData({ loading: false });
    }
  },

  wxLoginCode(): Promise<string> {
    return new Promise((resolve, reject) => {
      wx.login({
        success: (res) => {
          if (res.code) {
            resolve(res.code);
          } else {
            reject(new Error(res.errMsg || "wx.login 未返回 code"));
          }
        },
        fail: (res) => reject(new Error(res.errMsg || "wx.login 调用失败")),
      });
    });
  },

  async performLogin(): Promise<LoginResponse> {
    try {
      const code = await this.wxLoginCode();
      return await api.wxLogin(code);
    } catch (error) {
      if (shouldFallbackToDevLogin(error)) {
        return api.devLogin(getDevUserId());
      }
      throw error;
    }
  },

  async onLogin() {
    if (this.data.loading) return;
    this.setData({ loading: true, loadingText: "登录中…" });
    try {
      const response = await this.performLogin();
      saveLogin(response);
      this.autoResumed = true;
      openLandingForFamily(response.family);
    } catch (error) {
      this.showToast(errorText(error));
    } finally {
      this.setData({ loading: false });
    }
  },
});
