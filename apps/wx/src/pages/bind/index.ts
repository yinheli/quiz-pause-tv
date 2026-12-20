import { APP_COPY } from "../../core/copy";
import { apiErrorCode, errorText } from "../../core/errors";
import { formatClockFromIso, formatPairCode, localOffsetMinutes } from "../../core/format";
import type { ResolvedBindingDto } from "../../core/types";
import { api } from "../../utils/api";
import { getSession, isLoggedIn, saveFamily, updateSessionProfile } from "../../utils/session";

interface ResolvedView {
  ticketId: string;
  deviceName: string;
  pairCodeLabel: string;
  expiresLabel: string;
  validityNote: string;
}

type BindMethod = "scan" | "code";

interface BindData {
  loading: boolean;
  loadingText: string;
  toast: string;
  copy: typeof APP_COPY.bind;
  method: BindMethod;
  scanning: boolean;
  resolving: boolean;
  claiming: boolean;
  manualCode: string;
  codeComplete: boolean;
  codeFocus: boolean;
  error: string;
  resolved: ResolvedView | null;
  confirmLabel: string;
  showBack: boolean;
}

function buildResolved(dto: ResolvedBindingDto): ResolvedView {
  const offset = localOffsetMinutes();
  const expiresClock = formatClockFromIso(dto.expiresAt, offset);
  return {
    ticketId: dto.ticketId,
    deviceName: dto.deviceName,
    pairCodeLabel: formatPairCode(dto.pairCode),
    expiresLabel: `${APP_COPY.bind.validityNote} · 有效期至 ${expiresClock}`,
    validityNote: APP_COPY.bind.validityNote,
  };
}

Page({
  data: {
    loading: false,
    loadingText: "加载中…",
    toast: "",
    copy: APP_COPY.bind,
    method: "scan",
    scanning: false,
    resolving: false,
    claiming: false,
    manualCode: "",
    codeComplete: false,
    codeFocus: false,
    error: "",
    resolved: null,
    confirmLabel: APP_COPY.bind.confirmButtonPrefix,
    showBack: false,
  } as BindData,

  toastTimer: null as ReturnType<typeof setTimeout> | null,
  checkedFamily: false,

  onShow() {
    if (!isLoggedIn()) {
      wx.reLaunch({ url: "/pages/welcome/index" });
      return;
    }
    const hasNativeBack = getCurrentPages().length > 1;
    this.setData({ showBack: !hasNativeBack });
    wx.hideHomeButton();
    if (!this.checkedFamily) {
      this.checkedFamily = true;
      void this.ensureFamily();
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

  async ensureFamily() {
    if (!isLoggedIn()) return;
    this.setData({ loading: true, loadingText: "加载中…" });
    try {
      const me = await api.me();
      updateSessionProfile(me.parent, me.family);
      if (!me.family) {
        wx.reLaunch({ url: "/pages/create-family/index" });
      }
    } catch (error) {
      this.showToast(errorText(error));
    } finally {
      this.setData({ loading: false });
    }
  },

  onBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack();
      return;
    }
    const family = getSession()?.family ?? null;
    wx.reLaunch({
      url: family && family.devices.length > 0 ? "/pages/home/index" : "/pages/me/index",
    });
  },

  onSwitchMethod(event: WechatMiniprogram.TouchEvent) {
    if (this.data.scanning || this.data.resolving || this.data.claiming) return;
    const raw = event.currentTarget.dataset.method;
    if (raw !== "scan" && raw !== "code") return;
    if (raw === this.data.method) return;
    this.setData({
      method: raw,
      codeFocus: raw === "code",
      error: "",
    });
  },

  onReset() {
    if (this.data.resolving || this.data.claiming) return;
    this.setData({
      resolved: null,
      error: "",
      manualCode: "",
      codeComplete: false,
      codeFocus: false,
      confirmLabel: APP_COPY.bind.confirmButtonPrefix,
    });
  },

  onManualInput(event: WechatMiniprogram.Input) {
    const digits = event.detail.value.replace(/\D+/g, "").slice(0, 6);
    this.setData({
      manualCode: digits,
      codeComplete: digits.length === 6,
      error: "",
    });
  },

  onScan() {
    if (this.data.scanning || this.data.resolving || this.data.claiming) return;
    this.setData({ scanning: true, error: "" });
    wx.scanCode({
      onlyFromCamera: false,
      scanType: ["qrCode"],
      success: (result) => {
        const text = (result.result ?? "").trim();
        this.setData({ scanning: false });
        if (!text) {
          this.showToast(APP_COPY.bind.scanFailToast);
          return;
        }
        if (/^\d{6}$/.test(text)) {
          void this.resolve({ pairCode: text });
        } else {
          void this.resolve({ qrPayload: text });
        }
      },
      fail: () => {
        this.setData({ scanning: false });
        this.showToast(APP_COPY.bind.scanFailToast);
      },
    });
  },

  onManualResolve() {
    if (this.data.resolving || this.data.claiming) return;
    if (!this.data.codeComplete) {
      this.showToast(APP_COPY.bind.missingCodeToast);
      return;
    }
    void this.resolve({ pairCode: this.data.manualCode });
  },

  async resolve(input: { pairCode?: string; qrPayload?: string }) {
    this.setData({
      resolving: true,
      error: "",
      codeFocus: false,
      loading: true,
      loadingText: "正在查询电视…",
    });
    try {
      const dto = await api.resolveBinding(input);
      const view = buildResolved(dto);
      this.setData({
        resolved: view,
        error: "",
        confirmLabel: `${APP_COPY.bind.confirmButtonPrefix}「${view.deviceName}」`,
      });
    } catch (error) {
      const message = errorText(error);
      this.setData({ resolved: null, error: message });
      if (message) this.showToast(message);
    } finally {
      this.setData({ resolving: false, loading: false });
    }
  },

  async onConfirmClaim() {
    const resolved = this.data.resolved;
    if (!resolved || this.data.claiming) return;
    this.setData({ claiming: true, loading: true, loadingText: "正在确认绑定…", error: "" });
    try {
      const response = await api.claimBinding(resolved.ticketId);
      saveFamily(response.family);
      wx.reLaunch({ url: "/pages/home/index" });
    } catch (error) {
      const code = apiErrorCode(error);
      if (code === "BINDING_TICKET_EXPIRED" || code === "BINDING_TICKET_ALREADY_CLAIMED") {
        this.setData({ resolved: null });
      }
      const message = errorText(error);
      this.setData({ error: message });
      if (message) this.showToast(message);
    } finally {
      this.setData({ claiming: false, loading: false });
    }
  },
});
