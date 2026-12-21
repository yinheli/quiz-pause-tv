import {
  APP_COPY,
  formatAgeTierLabel,
  formatModeName,
  formatRuleDescription,
  formatRuleSummary,
} from "../../core/copy";
import { apiErrorCode, errorText } from "../../core/errors";
import {
  deriveTodayStatus,
  formatClockFromIso,
  formatDeviceStatus,
  formatParentAuthLine,
  formatRecentUnlockLine,
  formatUnlockRemainingMinutes,
  localOffsetMinutes,
  type TodayStatusView,
} from "../../core/format";
import { isMode, stepUnlockMinutes, validateUnlockDuration } from "../../core/rules";
import type { DeviceSummaryDto, FamilyDto, Mode, UnlockRecordDto } from "../../core/types";
import { api } from "../../utils/api";
import { serverNowMs } from "../../utils/request";
import {
  isLoggedIn,
  pendingSyncForFamily,
  rememberPendingSync,
  saveFamily,
  updateSessionProfile,
} from "../../utils/session";
import { syncTabBar } from "../../utils/tab-bar";

interface DeviceChipView {
  id: string;
  name: string;
  selected: boolean;
}

interface StatItem {
  value: number;
  label: string;
}

interface ActiveUnlockView {
  id: string;
  untilLabel: string;
  remainingMinutes: number;
}

interface UnlockModalState {
  mode: "new" | "extend";
  duration: number;
  custom: boolean;
  customMinutes: number;
  submitting: boolean;
  offline: boolean;
  confirmLabel: string;
  error: string;
  activeUntilLabel: string;
  activeRemainingMinutes: number;
}

interface HomeData {
  loading: boolean;
  loadingText: string;
  toast: string;
  loaded: boolean;
  hasDevices: boolean;
  hasMultipleDevices: boolean;
  devices: DeviceChipView[];
  selectedDeviceId: string;
  deviceName: string;
  deviceStatusLabel: string;
  deviceStatusDot: string;
  deviceLastSeenLabel: string;
  deviceOnline: boolean;
  deviceModeName: string;
  today: TodayStatusView;
  mode: Mode;
  modeName: string;
  modeTag: string;
  modeSummary: string;
  modeDescription: string;
  memberActive: boolean;
  ageTierLabel: string;
  stats: StatItem[];
  recentUnlockLine: string;
  parentAuthLine: string;
  activeUnlock: ActiveUnlockView | null;
  offlineBanner: string;
  pendingBanner: string;
  suspendedBanner: string;
  unlockModal: UnlockModalState | null;
  unlockClosing: boolean;
  endUnlockModal: boolean;
  endUnlockClosing: boolean;
  ending: boolean;
  memberModal: boolean;
  modeBusy: boolean;
  forceLockActive: boolean;
  forceLockBusy: boolean;
  lockCopy: typeof APP_COPY.lock;
  homeCopy: typeof APP_COPY.home;
  unlockCopy: typeof APP_COPY.unlock;
  rulesCopy: typeof APP_COPY.rules;
  defaultRulesTitle: string;
  viewRules: string;
  durationChoices: ReadonlyArray<number>;
}

function defaultToday(): TodayStatusView {
  return deriveTodayStatus({
    today: null,
    mode: "challenge",
    rules: { D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 },
    activeUnlock: null,
    nowMs: Date.now(),
    offsetMinutes: localOffsetMinutes(),
  });
}

function confirmLabelFor(
  mode: "new" | "extend",
  custom: boolean,
  duration: number,
  customMinutes: number,
  submitting: boolean,
): string {
  if (submitting) return APP_COPY.unlock.submitting;
  const minutes = custom ? customMinutes : duration;
  const prefix =
    mode === "extend" ? APP_COPY.unlock.confirmExtendPrefix : APP_COPY.unlock.confirmNewPrefix;
  return `${prefix} ${minutes} ${APP_COPY.unlock.minuteUnit}`;
}

Page({
  data: {
    loading: true,
    loadingText: "正在加载…",
    toast: "",
    loaded: false,
    hasDevices: false,
    hasMultipleDevices: false,
    devices: [],
    selectedDeviceId: "",
    deviceName: "",
    deviceStatusLabel: "",
    deviceStatusDot: "offline",
    deviceLastSeenLabel: "",
    deviceOnline: false,
    deviceModeName: formatModeName("challenge"),
    today: defaultToday(),
    mode: "challenge",
    modeName: formatModeName("challenge"),
    modeTag: "",
    modeSummary: formatRuleSummary("challenge", { D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 }),
    modeDescription: formatRuleDescription("challenge", {
      D: 20,
      S: 10,
      B: 10,
      H: 30,
      R: 10,
      T: 5,
    }),
    memberActive: false,
    ageTierLabel: formatAgeTierLabel("3-5"),
    stats: [],
    recentUnlockLine: APP_COPY.home.recentUnlockEmpty,
    parentAuthLine: "",
    activeUnlock: null,
    offlineBanner: "",
    pendingBanner: "",
    suspendedBanner: "",
    unlockModal: null,
    unlockClosing: false,
    endUnlockModal: false,
    endUnlockClosing: false,
    ending: false,
    memberModal: false,
    modeBusy: false,
    forceLockActive: false,
    forceLockBusy: false,
    lockCopy: APP_COPY.lock,
    homeCopy: APP_COPY.home,
    unlockCopy: APP_COPY.unlock,
    rulesCopy: APP_COPY.rules,
    defaultRulesTitle: APP_COPY.home.defaultRulesTitle,
    viewRules: APP_COPY.home.viewRules,
    durationChoices: [15, 30, 60],
  } as HomeData,

  toastTimer: null as ReturnType<typeof setTimeout> | null,
  refreshTimer: null as ReturnType<typeof setInterval> | null,
  unlockCloseTimer: null as ReturnType<typeof setTimeout> | null,
  endUnlockCloseTimer: null as ReturnType<typeof setTimeout> | null,
  refreshing: false,
  redirectedToBind: false,
  currentFamily: null as FamilyDto | null,
  currentDevice: null as DeviceSummaryDto | null,
  currentActiveUnlock: null as UnlockRecordDto | null,

  onShow() {
    if (!isLoggedIn()) {
      wx.reLaunch({ url: "/pages/welcome/index" });
      return;
    }
    syncTabBar(this, "home");
    void this.refresh(!this.data.loaded);
    this.startTimer();
  },

  onHide() {
    this.stopTimer();
  },

  onUnload() {
    this.stopTimer();
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (this.unlockCloseTimer) clearTimeout(this.unlockCloseTimer);
    if (this.endUnlockCloseTimer) clearTimeout(this.endUnlockCloseTimer);
  },

  async onPullDownRefresh() {
    await this.refresh(false);
    wx.stopPullDownRefresh();
  },

  startTimer() {
    this.stopTimer();
    this.refreshTimer = setInterval(() => {
      if (!this.data.unlockModal && !this.data.endUnlockModal) {
        void this.refresh(false);
      }
    }, 15000);
  },

  stopTimer() {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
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

  buildUnlockModal(
    mode: "new" | "extend",
    patch: Partial<UnlockModalState> = {},
  ): UnlockModalState {
    const base: UnlockModalState = {
      mode,
      duration: 30,
      custom: false,
      customMinutes: 45,
      submitting: false,
      offline: this.currentDevice ? !this.currentDevice.online : true,
      confirmLabel: "",
      error: "",
      activeUntilLabel: "",
      activeRemainingMinutes: 0,
    };
    if (this.currentActiveUnlock) {
      const offset = localOffsetMinutes();
      base.activeUntilLabel = formatClockFromIso(this.currentActiveUnlock.endsAt, offset);
      base.activeRemainingMinutes = formatUnlockRemainingMinutes(
        this.currentActiveUnlock.endsAt,
        serverNowMs(),
      );
    }
    const next = { ...base, ...patch };
    next.confirmLabel = confirmLabelFor(
      next.mode,
      next.custom,
      next.duration,
      next.customMinutes,
      next.submitting,
    );
    return next;
  },

  async refresh(showLoading: boolean) {
    if (this.refreshing) return;
    if (!isLoggedIn()) {
      wx.reLaunch({ url: "/pages/welcome/index" });
      return;
    }
    this.refreshing = true;
    if (showLoading) {
      this.setData({ loading: true, loadingText: "正在加载…" });
    }
    try {
      const me = await api.me();
      updateSessionProfile(me.parent, me.family);
      if (!me.family) {
        saveFamily(null);
        wx.reLaunch({ url: "/pages/create-family/index" });
        return;
      }
      const family = me.family;
      this.currentFamily = family;
      saveFamily(family);
      if (family.devices.length === 0) {
        this.currentDevice = null;
        this.currentActiveUnlock = null;
        if (this.redirectedToBind) {
          wx.switchTab({
            url: "/pages/me/index",
            fail: () => wx.reLaunch({ url: "/pages/me/index" }),
          });
          return;
        }
        this.redirectedToBind = true;
        wx.navigateTo({
          url: "/pages/bind/index",
          fail: () => wx.reLaunch({ url: "/pages/me/index" }),
        });
        return;
      }
      const selected =
        family.devices.find((device) => device.id === this.data.selectedDeviceId) ??
        family.devices[0];
      if (!selected) return;
      let activeUnlock = selected.activeUnlock;
      let history: UnlockRecordDto[] = [];
      try {
        const state = await api.getUnlocks(selected.id);
        activeUnlock = state.active ?? activeUnlock;
        history = state.history;
      } catch (error) {
        const message = errorText(error);
        if (message) this.showToast(message);
      }
      this.currentDevice = selected;
      this.currentActiveUnlock = activeUnlock;
      this.applyBoundView(family, selected, activeUnlock, history);
    } catch (error) {
      const message = errorText(error);
      if (message) this.showToast(message);
    } finally {
      this.refreshing = false;
      this.setData({ loading: false, loaded: true });
    }
  },

  applyBoundView(
    family: FamilyDto,
    device: DeviceSummaryDto,
    activeUnlock: UnlockRecordDto | null,
    history: UnlockRecordDto[],
  ) {
    const offset = localOffsetMinutes();
    const nowMs = serverNowMs();
    const mode = family.mode;
    const status = deriveTodayStatus({
      today: device.today,
      mode,
      rules: family.rules,
      activeUnlock,
      nowMs,
      offsetMinutes: offset,
    });
    const deviceStatus = formatDeviceStatus(device, offset);
    const pending = pendingSyncForFamily(family);
    const stats: StatItem[] =
      mode === "gentle"
        ? [
            { value: status.reminderCount, label: APP_COPY.home.todayStatsGentle[0] },
            { value: status.watchedMinutes, label: APP_COPY.home.todayStatsGentle[1] },
            { value: status.hardCapMinutes, label: APP_COPY.home.todayStatsGentle[2] },
          ]
        : [
            { value: status.gateTriggers, label: APP_COPY.home.todayStatsChallenge[0] },
            { value: status.attempts, label: APP_COPY.home.todayStatsChallenge[1] },
            { value: status.rewardMinutes, label: APP_COPY.home.todayStatsChallenge[2] },
          ];
    const activeUnlockView: ActiveUnlockView | null = activeUnlock
      ? {
          id: activeUnlock.id,
          untilLabel: status.unlockUntilLabel,
          remainingMinutes: status.unlockRemainingMinutes,
        }
      : null;
    this.setData({
      hasDevices: true,
      hasMultipleDevices: family.devices.length > 1,
      devices: family.devices.map((item) => ({
        id: item.id,
        name: item.name,
        selected: item.id === device.id,
      })),
      selectedDeviceId: device.id,
      deviceName: device.name,
      deviceStatusLabel: deviceStatus.label,
      deviceStatusDot: deviceStatus.dotClass,
      deviceLastSeenLabel: deviceStatus.lastSeenLabel,
      deviceOnline: device.online,
      forceLockActive: device.forceLock?.active === true,
      deviceModeName: formatModeName(mode),
      today: status,
      mode,
      modeName: formatModeName(mode),
      modeTag: family.membership.active ? APP_COPY.home.memberCustomTag : "",
      modeSummary: formatRuleSummary(mode, family.rules),
      modeDescription: formatRuleDescription(mode, family.rules),
      memberActive: family.membership.active,
      ageTierLabel: formatAgeTierLabel(family.ageTier),
      stats,
      recentUnlockLine: formatRecentUnlockLine(history, offset, nowMs),
      parentAuthLine: status.parentSeconds > 0 ? formatParentAuthLine(status.parentSeconds) : "",
      activeUnlock: activeUnlockView,
      offlineBanner: device.online ? "" : APP_COPY.home.offlineBanner,
      pendingBanner: pending ? APP_COPY.home.pendingSyncBanner : "",
      suspendedBanner:
        device.suspendReason === "membership_expired" ? APP_COPY.home.suspendedBanner : "",
    });
  },

  onSelectDevice(event: WechatMiniprogram.TouchEvent) {
    const id = event.currentTarget.dataset.id as string | undefined;
    if (!id || id === this.data.selectedDeviceId) return;
    this.setData({ selectedDeviceId: id });
    void this.refresh(false);
  },

  onSwitchMode(event: WechatMiniprogram.TouchEvent) {
    const mode = event.currentTarget.dataset.mode as string | undefined;
    if (!isMode(mode) || mode === this.data.mode || this.data.modeBusy) return;
    const family = this.currentFamily;
    if (!family) return;
    this.setData({ modeBusy: true });
    void (async () => {
      try {
        const response = await api.updateRules({ mode });
        rememberPendingSync(family.id, response.epoch, response.devices);
        await this.refresh(false);
      } catch (error) {
        this.showToast(errorText(error));
      } finally {
        this.setData({ modeBusy: false });
      }
    })();
  },

  onOpenUnlock() {
    const device = this.currentDevice;
    if (!device) return;
    const mode = this.currentActiveUnlock ? "extend" : "new";
    if (this.unlockCloseTimer) {
      clearTimeout(this.unlockCloseTimer);
      this.unlockCloseTimer = null;
    }
    this.setData({ unlockModal: this.buildUnlockModal(mode), unlockClosing: false });
  },

  dismissUnlockModal() {
    if (!this.data.unlockModal || this.data.unlockClosing) return;
    this.setData({ unlockClosing: true });
    if (this.unlockCloseTimer) clearTimeout(this.unlockCloseTimer);
    this.unlockCloseTimer = setTimeout(() => {
      this.unlockCloseTimer = null;
      this.setData({ unlockModal: null, unlockClosing: false });
    }, 200);
  },

  onCloseUnlock() {
    if (this.data.unlockModal?.submitting) return;
    this.dismissUnlockModal();
  },

  patchUnlockModal(patch: Partial<UnlockModalState>) {
    const current = this.data.unlockModal;
    if (!current) return;
    const next = { ...current, ...patch };
    next.confirmLabel = confirmLabelFor(
      next.mode,
      next.custom,
      next.duration,
      next.customMinutes,
      next.submitting,
    );
    this.setData({ unlockModal: next });
  },

  onPickDuration(event: WechatMiniprogram.TouchEvent) {
    const modal = this.data.unlockModal;
    if (!modal || modal.submitting || this.data.unlockClosing) return;
    const dataset = event.currentTarget.dataset;
    if (String(dataset.custom) === "1") {
      if (!this.data.memberActive) return;
      this.patchUnlockModal({ custom: true });
      return;
    }
    const minutes = Number(dataset.minutes);
    if (!Number.isFinite(minutes)) return;
    this.patchUnlockModal({ custom: false, duration: minutes });
  },

  onCustomStep(event: WechatMiniprogram.TouchEvent) {
    const modal = this.data.unlockModal;
    if (!modal || modal.submitting || this.data.unlockClosing || !this.data.memberActive) return;
    const delta = Number(event.currentTarget.dataset.delta);
    if (!Number.isFinite(delta)) return;
    const customMinutes = stepUnlockMinutes(modal.customMinutes, delta);
    this.patchUnlockModal({ custom: true, customMinutes });
  },

  onConfirmUnlock() {
    const modal = this.data.unlockModal;
    const device = this.currentDevice;
    if (!modal || !device || modal.submitting || this.data.unlockClosing) return;
    if (modal.offline || !device.online) {
      this.patchUnlockModal({ offline: true, error: "" });
      this.showToast(APP_COPY.unlock.offlineToast);
      return;
    }
    const minutes = modal.custom ? modal.customMinutes : modal.duration;
    const validation = validateUnlockDuration(minutes, this.data.memberActive);
    if (!validation.ok) {
      this.patchUnlockModal({ error: validation.errors.join("；") });
      return;
    }
    const mode = modal.mode;
    const active = this.currentActiveUnlock;
    if (mode === "extend" && !active) {
      this.setData({ unlockModal: null, unlockClosing: false });
      this.showToast("这次临时解除已经结束，请重新创建。");
      void this.refresh(false);
      return;
    }
    this.patchUnlockModal({ submitting: true, error: "" });
    void (async () => {
      try {
        if (mode === "extend" && active) {
          await api.extendUnlock(device.id, active.id, { minutes });
        } else {
          await api.createUnlock(device.id, { minutes });
        }
        this.setData({ unlockModal: null, unlockClosing: false });
        await this.refresh(false);
      } catch (error) {
        const code = apiErrorCode(error);
        const message = errorText(error);
        if (
          code === "DEVICE_OFFLINE" ||
          code === "UNLOCK_ALREADY_ACTIVE" ||
          code === "UNLOCK_NOT_ACTIVE"
        ) {
          this.setData({ unlockModal: null, unlockClosing: false });
          this.showToast(message);
          await this.refresh(false);
        } else {
          this.patchUnlockModal({ submitting: false, error: message });
        }
      }
    })();
  },

  onAskEndUnlock() {
    const active = this.currentActiveUnlock;
    const device = this.currentDevice;
    if (!active || !device) return;
    if (!device.online) {
      this.showToast(APP_COPY.unlock.offlineToast);
      return;
    }
    if (this.endUnlockCloseTimer) {
      clearTimeout(this.endUnlockCloseTimer);
      this.endUnlockCloseTimer = null;
    }
    this.setData({ endUnlockModal: true, endUnlockClosing: false });
  },

  dismissEndUnlockModal() {
    if (!this.data.endUnlockModal || this.data.endUnlockClosing) return;
    this.setData({ endUnlockClosing: true });
    if (this.endUnlockCloseTimer) clearTimeout(this.endUnlockCloseTimer);
    this.endUnlockCloseTimer = setTimeout(() => {
      this.endUnlockCloseTimer = null;
      this.setData({ endUnlockModal: false, endUnlockClosing: false });
    }, 200);
  },

  onCloseEndUnlock() {
    if (this.data.ending) return;
    this.dismissEndUnlockModal();
  },

  onConfirmEndUnlock() {
    const active = this.currentActiveUnlock;
    const device = this.currentDevice;
    if (!active || !device || this.data.ending || this.data.endUnlockClosing) return;
    if (!device.online) {
      this.setData({ endUnlockModal: false, endUnlockClosing: false });
      this.showToast(APP_COPY.unlock.offlineToast);
      return;
    }
    this.setData({ ending: true });
    void (async () => {
      try {
        await api.endUnlock(device.id, active.id);
        this.setData({ endUnlockModal: false, endUnlockClosing: false });
        await this.refresh(false);
      } catch (error) {
        this.setData({ endUnlockModal: false, endUnlockClosing: false });
        this.showToast(errorText(error));
        await this.refresh(false);
      } finally {
        this.setData({ ending: false });
      }
    })();
  },

  onForceLock() {
    const device = this.currentDevice;
    if (!device || this.data.forceLockBusy) return;
    if (!device.online) {
      this.showToast(APP_COPY.lock.forceLockOffline);
      return;
    }
    this.setData({ forceLockBusy: true });
    void (async () => {
      try {
        await api.forceLock(device.id);
        await this.refresh(false);
      } catch (error) {
        this.showToast(errorText(error));
      } finally {
        this.setData({ forceLockBusy: false });
      }
    })();
  },

  onReleaseForceLock() {
    const device = this.currentDevice;
    if (!device || this.data.forceLockBusy) return;
    this.setData({ forceLockBusy: true });
    void (async () => {
      try {
        await api.releaseForceLock(device.id);
        await this.refresh(false);
      } catch (error) {
        this.showToast(errorText(error));
      } finally {
        this.setData({ forceLockBusy: false });
      }
    })();
  },

  onOpenMember() {
    this.setData({ memberModal: true });
  },

  onCloseMember() {
    this.setData({ memberModal: false });
  },

  onGoDeviceSettings() {
    const id = this.data.selectedDeviceId;
    if (!id) return;
    wx.navigateTo({ url: `/pages/device/index?id=${encodeURIComponent(id)}` });
  },

  onGoRules() {
    wx.switchTab({
      url: "/pages/rules/index",
      fail: () => wx.reLaunch({ url: "/pages/rules/index" }),
    });
  },
});
