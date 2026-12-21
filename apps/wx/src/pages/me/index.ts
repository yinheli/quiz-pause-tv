import { APP_COPY, formatAgeTierLabel, validateDeviceName } from "../../core/copy";
import { errorText } from "../../core/errors";
import { formatDeviceStatus, formatMembershipStatus, localOffsetMinutes } from "../../core/format";
import type { DeviceSummaryDto, FamilyDto } from "../../core/types";
import { api } from "../../utils/api";
import { clearSession, isLoggedIn, saveFamily, updateSessionProfile } from "../../utils/session";

interface DevicePageView {
  id: string;
  name: string;
  primaryTag: string;
  statusLabel: string;
  statusDot: string;
  lastSeenLabel: string;
}

interface UnbindModalState {
  deviceId: string;
  deviceName: string;
  hasActiveUnlock: boolean;
}

interface RenameModalState {
  deviceId: string;
  originalName: string;
  name: string;
  error: string;
}

interface MeData {
  loading: boolean;
  loadingText: string;
  toast: string;
  loaded: boolean;
  working: boolean;
  copy: typeof APP_COPY.me;
  memberActive: boolean;
  familyTitle: string;
  childMeta: string;
  avatarInitial: string;
  membershipTag: string;
  membershipTitle: string;
  membershipDetail: string;
  membershipExpiresLabel: string;
  devices: DevicePageView[];
  deviceCountLabel: string;
  bindButtonLabel: string;
  hasDevices: boolean;
  unbindModal: UnbindModalState | null;
  renameModal: RenameModalState | null;
  logoutModal: boolean;
  memberModal: boolean;
}

function buildDeviceViews(devices: DeviceSummaryDto[], offsetMinutes: number): DevicePageView[] {
  return devices.map((device, index) => {
    const status = formatDeviceStatus(device, offsetMinutes);
    return {
      id: device.id,
      name: device.name,
      primaryTag: index === 0 ? APP_COPY.me.primaryTag : "",
      statusLabel: status.label,
      statusDot: status.dotClass,
      lastSeenLabel: status.lastSeenLabel,
    };
  });
}

Page({
  data: {
    loading: true,
    loadingText: "正在加载…",
    toast: "",
    loaded: false,
    working: false,
    copy: APP_COPY.me,
    memberActive: false,
    familyTitle: "宝贝的家",
    childMeta: "宝贝 · 3–5 岁",
    avatarInitial: "宝",
    membershipTag: "免费版",
    membershipTitle: "免费版",
    membershipDetail: "",
    membershipExpiresLabel: "",
    devices: [],
    deviceCountLabel: "0 台",
    bindButtonLabel: APP_COPY.me.bindFirst,
    hasDevices: false,
    unbindModal: null,
    renameModal: null,
    logoutModal: false,
    memberModal: false,
  } as MeData,

  toastTimer: null as ReturnType<typeof setTimeout> | null,
  refreshing: false,
  family: null as FamilyDto | null,

  onShow() {
    if (!isLoggedIn()) {
      wx.reLaunch({ url: "/pages/welcome/index" });
      return;
    }
    void this.load(!this.data.loaded);
  },

  onUnload() {
    if (this.toastTimer) clearTimeout(this.toastTimer);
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
      this.applyView(family);
    } catch (error) {
      const message = errorText(error);
      if (message) this.showToast(message);
    } finally {
      this.refreshing = false;
      this.setData({ loading: false, loaded: true });
    }
  },

  applyView(family: FamilyDto) {
    const offset = localOffsetMinutes();
    const name = family.childNickname?.trim() || "宝贝";
    const membership = formatMembershipStatus(family.membership, offset);
    const devices = buildDeviceViews(family.devices, offset);
    this.setData({
      memberActive: membership.active,
      familyTitle: `${name}的家`,
      childMeta: `${name} · ${formatAgeTierLabel(family.ageTier)}`,
      avatarInitial: name.slice(0, 1),
      membershipTag: membership.tag,
      membershipTitle: membership.title,
      membershipDetail: membership.detail,
      membershipExpiresLabel: membership.expiresLabel,
      devices,
      deviceCountLabel: `${family.devices.length} 台`,
      bindButtonLabel: family.devices.length > 0 ? APP_COPY.me.bindAnother : APP_COPY.me.bindFirst,
      hasDevices: family.devices.length > 0,
    });
  },

  onBindAnother() {
    if (this.data.hasDevices && !this.data.memberActive) {
      this.setData({ memberModal: true });
      this.showToast(APP_COPY.me.memberModalContext);
      return;
    }
    wx.navigateTo({ url: "/pages/bind/index" });
  },

  onAskRename(event: WechatMiniprogram.TouchEvent) {
    const id = event.currentTarget.dataset.id as string | undefined;
    const family = this.family;
    if (!id || !family) return;
    const device = family.devices.find((item) => item.id === id);
    if (!device) return;
    this.setData({
      renameModal: {
        deviceId: device.id,
        originalName: device.name,
        name: device.name,
        error: "",
      },
    });
  },

  onRenameInput(event: WechatMiniprogram.Input) {
    const modal = this.data.renameModal;
    if (!modal) return;
    this.setData({
      renameModal: { ...modal, name: event.detail.value, error: "" },
    });
  },

  onCloseRename() {
    if (this.data.working) return;
    this.setData({ renameModal: null });
  },

  onConfirmRename() {
    const modal = this.data.renameModal;
    if (!modal || this.data.working) return;
    const validation = validateDeviceName(modal.name);
    if (!validation.ok) {
      this.setData({
        renameModal: { ...modal, error: validation.error ?? "请输入电视名称。" },
      });
      return;
    }
    if (validation.name === modal.originalName) {
      this.setData({ renameModal: null });
      return;
    }
    this.setData({
      working: true,
      loading: true,
      loadingText: APP_COPY.me.renameSaving,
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
          this.family = nextFamily;
          saveFamily(nextFamily);
          this.applyView(nextFamily);
        }
        this.setData({ renameModal: null });
        this.showToast(APP_COPY.me.renameSavedToast);
      } catch (error) {
        const message = errorText(error);
        if (message) {
          this.setData({ renameModal: { ...modal, name: validation.name, error: message } });
        } else {
          this.setData({ renameModal: null });
        }
      } finally {
        this.setData({ working: false, loading: false });
      }
    })();
  },

  onAskUnbind(event: WechatMiniprogram.TouchEvent) {
    const id = event.currentTarget.dataset.id as string | undefined;
    const family = this.family;
    if (!id || !family) return;
    const device = family.devices.find((item) => item.id === id);
    if (!device) return;
    this.setData({
      unbindModal: {
        deviceId: device.id,
        deviceName: device.name,
        hasActiveUnlock: Boolean(device.activeUnlock),
      },
    });
  },

  onCloseUnbind() {
    if (this.data.working) return;
    this.setData({ unbindModal: null });
  },

  onConfirmUnbind() {
    const modal = this.data.unbindModal;
    if (!modal || this.data.working) return;
    this.setData({ working: true, loading: true, loadingText: "正在解绑…" });
    void (async () => {
      try {
        await api.deleteDevice(modal.deviceId);
        this.setData({ unbindModal: null });
        const me = await api.me();
        updateSessionProfile(me.parent, me.family);
        if (me.family) {
          this.family = me.family;
          saveFamily(me.family);
          this.applyView(me.family);
        }
      } catch (error) {
        this.setData({ unbindModal: null });
        this.showToast(errorText(error));
      } finally {
        this.setData({ working: false, loading: false });
      }
    })();
  },

  onOpenMember() {
    this.setData({ memberModal: true });
  },

  onCloseMember() {
    this.setData({ memberModal: false });
  },

  onOpenBoundaries() {
    wx.navigateTo({ url: "/pages/boundaries/index" });
  },

  onOpenPrivacy() {
    wx.navigateTo({ url: "/pages/privacy/index" });
  },

  onAskLogout() {
    this.setData({ logoutModal: true });
  },

  onCloseLogout() {
    if (this.data.working) return;
    this.setData({ logoutModal: false });
  },

  onConfirmLogout() {
    if (this.data.working) return;
    this.setData({ working: true, loading: true, loadingText: "正在退出…" });
    void (async () => {
      try {
        await api.logout();
      } catch (error) {
        void error;
      } finally {
        clearSession();
        this.setData({ working: false, loading: false, logoutModal: false });
        wx.reLaunch({ url: "/pages/welcome/index" });
      }
    })();
  },
});
