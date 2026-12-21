import { APP_COPY, validateDeviceName } from "../../core/copy";
import { errorText } from "../../core/errors";
import { formatDeviceStatus, localOffsetMinutes } from "../../core/format";
import type { DeviceSummaryDto, FamilyDto } from "../../core/types";
import { api } from "../../utils/api";
import { isLoggedIn, saveFamily, updateSessionProfile } from "../../utils/session";

interface RenameModalState {
  deviceId: string;
  originalName: string;
  name: string;
  error: string;
}

interface UnbindModalState {
  deviceId: string;
  deviceName: string;
  hasActiveUnlock: boolean;
}

interface DeviceData {
  loading: boolean;
  loadingText: string;
  toast: string;
  loaded: boolean;
  missing: boolean;
  working: boolean;
  copy: typeof APP_COPY.device;
  deviceName: string;
  deviceStatusLabel: string;
  deviceStatusDot: string;
  deviceLastSeenLabel: string;
  strictLockEnabled: boolean;
  strictLockBusy: boolean;
  renameModal: RenameModalState | null;
  renameClosing: boolean;
  unbindModal: UnbindModalState | null;
  unbindClosing: boolean;
}

Page({
  data: {
    loading: true,
    loadingText: "正在加载…",
    toast: "",
    loaded: false,
    missing: false,
    working: false,
    copy: APP_COPY.device,
    deviceName: "",
    deviceStatusLabel: "",
    deviceStatusDot: "offline",
    deviceLastSeenLabel: "",
    strictLockEnabled: false,
    strictLockBusy: false,
    renameModal: null,
    renameClosing: false,
    unbindModal: null,
    unbindClosing: false,
  } as DeviceData,

  toastTimer: null as ReturnType<typeof setTimeout> | null,
  renameCloseTimer: null as ReturnType<typeof setTimeout> | null,
  unbindCloseTimer: null as ReturnType<typeof setTimeout> | null,
  refreshing: false,
  deviceId: "",
  family: null as FamilyDto | null,

  onLoad(options: { id?: string }) {
    this.deviceId = options.id ? decodeURIComponent(options.id) : "";
  },

  onShow() {
    if (!isLoggedIn()) {
      wx.reLaunch({ url: "/pages/welcome/index" });
      return;
    }
    if (!this.deviceId) {
      this.setData({ loading: false, loaded: true, missing: true });
      return;
    }
    void this.load(!this.data.loaded);
  },

  onUnload() {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (this.renameCloseTimer) clearTimeout(this.renameCloseTimer);
    if (this.unbindCloseTimer) clearTimeout(this.unbindCloseTimer);
  },

  async onPullDownRefresh() {
    await this.load(false);
    wx.stopPullDownRefresh();
  },

  showToast(text: string) {
    if (!text) return;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.setData({ toast: text });
    this.toastTimer = setTimeout(() => {
      this.toastTimer = null;
      this.setData({ toast: "" });
    }, 2800);
  },

  noop() {},

  async load(showLoading: boolean) {
    if (this.refreshing) return;
    this.refreshing = true;
    if (showLoading) this.setData({ loading: true, loadingText: "正在加载…" });
    try {
      const me = await api.me();
      updateSessionProfile(me.parent, me.family);
      if (!me.family) {
        saveFamily(null);
        wx.reLaunch({ url: "/pages/create-family/index" });
        return;
      }
      const family = me.family;
      this.family = family;
      saveFamily(family);
      const device = family.devices.find((item) => item.id === this.deviceId);
      if (!device) {
        this.setData({ missing: true, loaded: true });
        return;
      }
      this.applyDevice(device, family);
    } catch (error) {
      const message = errorText(error);
      if (message) this.showToast(message);
    } finally {
      this.refreshing = false;
      this.setData({ loading: false, loaded: true });
    }
  },

  applyDevice(device: DeviceSummaryDto, family: FamilyDto) {
    const status = formatDeviceStatus(device, localOffsetMinutes());
    this.setData({
      missing: false,
      deviceName: device.name,
      deviceStatusLabel: status.label,
      deviceStatusDot: status.dotClass,
      deviceLastSeenLabel: status.lastSeenLabel,
      strictLockEnabled: device.strictLockEnabled,
    });
    this.deviceId = device.id;
    this.family = family;
  },

  onToggleStrictLock(event: WechatMiniprogram.SwitchChange) {
    if (this.data.strictLockBusy) return;
    const previous = this.data.strictLockEnabled;
    const enabled = Boolean(event.detail.value);
    if (enabled === previous) return;
    this.setData({ strictLockEnabled: enabled, strictLockBusy: true });
    void (async () => {
      try {
        const response = await api.setStrictLock(this.deviceId, { enabled });
        this.setData({ strictLockEnabled: response.device.strictLockEnabled });
      } catch (error) {
        this.setData({ strictLockEnabled: previous });
        this.showToast(errorText(error));
      } finally {
        this.setData({ strictLockBusy: false });
      }
    })();
  },

  onOpenRename() {
    const device = this.family?.devices.find((item) => item.id === this.deviceId);
    if (!device) return;
    if (this.renameCloseTimer) {
      clearTimeout(this.renameCloseTimer);
      this.renameCloseTimer = null;
    }
    this.setData({
      renameModal: {
        deviceId: device.id,
        originalName: device.name,
        name: device.name,
        error: "",
      },
      renameClosing: false,
    });
  },

  onRenameInput(event: WechatMiniprogram.Input) {
    const modal = this.data.renameModal;
    if (!modal || this.data.renameClosing) return;
    this.setData({
      renameModal: { ...modal, name: event.detail.value, error: "" },
    });
  },

  dismissRenameModal() {
    if (!this.data.renameModal || this.data.renameClosing) return;
    this.setData({ renameClosing: true });
    if (this.renameCloseTimer) clearTimeout(this.renameCloseTimer);
    this.renameCloseTimer = setTimeout(() => {
      this.renameCloseTimer = null;
      this.setData({ renameModal: null, renameClosing: false });
    }, 200);
  },

  onCloseRename() {
    if (this.data.working) return;
    this.dismissRenameModal();
  },

  onConfirmRename() {
    const modal = this.data.renameModal;
    if (!modal || this.data.working || this.data.renameClosing) return;
    const validation = validateDeviceName(modal.name);
    if (!validation.ok) {
      this.setData({
        renameModal: { ...modal, error: validation.error ?? "请输入电视名称。" },
      });
      return;
    }
    if (validation.name === modal.originalName) {
      this.dismissRenameModal();
      return;
    }
    this.setData({
      working: true,
      loading: true,
      loadingText: APP_COPY.device.renameSaving,
      renameModal: { ...modal, name: validation.name, error: "" },
    });
    void (async () => {
      try {
        const result = await api.renameDevice(modal.deviceId, { name: validation.name });
        const family = this.family;
        if (family) {
          const nextFamily: FamilyDto = {
            ...family,
            devices: family.devices.map((device) =>
              device.id === result.device.id ? result.device : device,
            ),
          };
          this.applyDevice(result.device, nextFamily);
          saveFamily(nextFamily);
        }
        this.setData({ renameModal: null, renameClosing: false });
        this.showToast(APP_COPY.device.renameSavedToast);
      } catch (error) {
        const message = errorText(error);
        if (message) {
          this.setData({ renameModal: { ...modal, name: validation.name, error: message } });
        } else {
          this.setData({ renameModal: null, renameClosing: false });
        }
      } finally {
        this.setData({ working: false, loading: false });
      }
    })();
  },

  onAskUnbind() {
    const device = this.family?.devices.find((item) => item.id === this.deviceId);
    if (!device) return;
    if (this.unbindCloseTimer) {
      clearTimeout(this.unbindCloseTimer);
      this.unbindCloseTimer = null;
    }
    this.setData({
      unbindModal: {
        deviceId: device.id,
        deviceName: device.name,
        hasActiveUnlock: Boolean(device.activeUnlock),
      },
      unbindClosing: false,
    });
  },

  dismissUnbindModal() {
    if (!this.data.unbindModal || this.data.unbindClosing) return;
    this.setData({ unbindClosing: true });
    if (this.unbindCloseTimer) clearTimeout(this.unbindCloseTimer);
    this.unbindCloseTimer = setTimeout(() => {
      this.unbindCloseTimer = null;
      this.setData({ unbindModal: null, unbindClosing: false });
    }, 200);
  },

  onCloseUnbind() {
    if (this.data.working) return;
    this.dismissUnbindModal();
  },

  onConfirmUnbind() {
    const modal = this.data.unbindModal;
    if (!modal || this.data.working) return;
    this.setData({ working: true, loading: true, loadingText: "正在解绑…" });
    void (async () => {
      try {
        await api.deleteDevice(modal.deviceId);
        this.setData({ unbindModal: null, unbindClosing: false });
        this.onBack();
      } catch (error) {
        this.setData({ unbindModal: null, unbindClosing: false });
        this.showToast(errorText(error));
      } finally {
        this.setData({ working: false, loading: false });
      }
    })();
  },

  onBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack();
    } else {
      wx.reLaunch({ url: "/pages/home/index" });
    }
  },
});
