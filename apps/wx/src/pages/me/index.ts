import { APP_COPY, formatAgeTierLabel } from "../../core/copy";
import { errorText } from "../../core/errors";
import { formatDeviceStatus, formatMembershipStatus, localOffsetMinutes } from "../../core/format";
import type { DeviceSummaryDto, FamilyDto } from "../../core/types";
import { api } from "../../utils/api";
import { clearSession, isLoggedIn, saveFamily, updateSessionProfile } from "../../utils/session";
import { setTabBarBlocked, syncTabBar } from "../../utils/tab-bar";

interface DevicePageView {
  id: string;
  name: string;
  statusLabel: string;
  statusDot: string;
  lastSeenLabel: string;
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
  logoutModal: boolean;
  logoutClosing: boolean;
  memberModal: boolean;
}

function buildDeviceViews(devices: DeviceSummaryDto[], offsetMinutes: number): DevicePageView[] {
  return devices.map((device) => {
    const status = formatDeviceStatus(device, offsetMinutes);
    return {
      id: device.id,
      name: device.name,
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
    logoutModal: false,
    logoutClosing: false,
    memberModal: false,
  } as MeData,

  toastTimer: null as ReturnType<typeof setTimeout> | null,
  logoutCloseTimer: null as ReturnType<typeof setTimeout> | null,
  refreshing: false,
  family: null as FamilyDto | null,

  onShow() {
    if (!isLoggedIn()) {
      wx.reLaunch({ url: "/pages/welcome/index" });
      return;
    }
    syncTabBar(this, "me");
    void this.load(!this.data.loaded);
  },

  onUnload() {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (this.logoutCloseTimer) clearTimeout(this.logoutCloseTimer);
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
      setTabBarBlocked(this, true);
      this.showToast(APP_COPY.me.memberModalContext);
      return;
    }
    wx.navigateTo({ url: "/pages/bind/index" });
  },

  onOpenDeviceSettings(event: WechatMiniprogram.TouchEvent) {
    const id = event.currentTarget.dataset.id as string | undefined;
    if (!id) return;
    wx.navigateTo({ url: `/pages/device/index?id=${encodeURIComponent(id)}` });
  },

  onOpenMember() {
    this.setData({ memberModal: true });
    setTabBarBlocked(this, true);
  },

  onCloseMember() {
    this.setData({ memberModal: false });
    setTabBarBlocked(this, false);
  },

  onOpenBoundaries() {
    wx.navigateTo({ url: "/pages/boundaries/index" });
  },

  onOpenPrivacy() {
    wx.navigateTo({ url: "/pages/privacy/index" });
  },

  onAskLogout() {
    if (this.logoutCloseTimer) {
      clearTimeout(this.logoutCloseTimer);
      this.logoutCloseTimer = null;
    }
    this.setData({ logoutModal: true, logoutClosing: false });
    setTabBarBlocked(this, true);
  },

  dismissLogoutModal() {
    if (!this.data.logoutModal || this.data.logoutClosing) return;
    this.setData({ logoutClosing: true });
    if (this.logoutCloseTimer) clearTimeout(this.logoutCloseTimer);
    this.logoutCloseTimer = setTimeout(() => {
      this.logoutCloseTimer = null;
      this.setData({ logoutModal: false, logoutClosing: false });
      setTabBarBlocked(this, false);
    }, 200);
  },

  onCloseLogout() {
    if (this.data.working) return;
    this.dismissLogoutModal();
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
        this.setData({ working: false, loading: false, logoutModal: false, logoutClosing: false });
        setTabBarBlocked(this, false);
        wx.reLaunch({ url: "/pages/welcome/index" });
      }
    })();
  },
});
