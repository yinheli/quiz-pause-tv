import { APP_COPY } from "../../core/copy";
import { apiErrorCode, errorText } from "../../core/errors";
import { formatClockFromIso, formatPairCode, localOffsetMinutes } from "../../core/format";
import type { ResolvedBindingDto } from "../../core/types";
import { api } from "../../utils/api";
import { isLoggedIn, saveFamily, setFlash, updateSessionProfile } from "../../utils/session";

interface ResolvedView {
  ticketId: string;
  deviceName: string;
  pairCodeLabel: string;
  expiresLabel: string;
  validityNote: string;
}

interface BindData {
  loading: boolean;
  loadingText: string;
  toast: string;
  copy: typeof APP_COPY.bind;
  scanning: boolean;
  resolving: boolean;
  claiming: boolean;
  manualCode: string;
  error: string;
  resolved: ResolvedView | null;
  confirmLabel: string;
  memberModal: boolean;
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
    scanning: false,
    resolving: false,
    claiming: false,
    manualCode: "",
    error: "",
    resolved: null,
    confirmLabel: APP_COPY.bind.confirmButtonPrefix,
    memberModal: false,
  } as BindData,

  toastTimer: null as ReturnType<typeof setTimeout> | null,
  checkedFamily: false,

  onShow() {
    if (!isLoggedIn()) {
      wx.reLaunch({ url: "/pages/welcome/index" });
      return;
    }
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
    } else {
      wx.reLaunch({ url: "/pages/home/index" });
    }
  },

  onReset() {
    if (this.data.resolving || this.data.claiming) return;
    this.setData({
      resolved: null,
      error: "",
      manualCode: "",
      confirmLabel: APP_COPY.bind.confirmButtonPrefix,
    });
  },

  onManualInput(event: WechatMiniprogram.Input) {
    const digits = event.detail.value.replace(/\D+/g, "").slice(0, 6);
    this.setData({ manualCode: digits });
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
    if (!/^\d{6}$/.test(this.data.manualCode)) {
      this.showToast(APP_COPY.bind.missingCodeToast);
      return;
    }
    void this.resolve({ pairCode: this.data.manualCode });
  },

  async resolve(input: { pairCode?: string; qrPayload?: string }) {
    this.setData({ resolving: true, error: "", loading: true, loadingText: "正在查询电视…" });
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
      setFlash(
        `${APP_COPY.bind.successToastPrefix}${response.device.name}${APP_COPY.bind.successToastSuffix}`,
      );
      wx.reLaunch({ url: "/pages/home/index" });
    } catch (error) {
      if (apiErrorCode(error) === "DEVICE_LIMIT_REACHED") {
        this.setData({ memberModal: true });
      }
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

  onOpenMember() {
    this.setData({ memberModal: true });
  },

  onCloseMember() {
    this.setData({ memberModal: false });
  },
});
