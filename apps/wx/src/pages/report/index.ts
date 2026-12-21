import { APP_COPY } from "../../core/copy";
import { apiErrorCode, errorText } from "../../core/errors";
import {
  buildReportView,
  formatMembershipStatus,
  localOffsetMinutes,
  type ReportDeviceView,
  type ReportView,
} from "../../core/format";
import type { FamilyDto } from "../../core/types";
import { api } from "../../utils/api";
import { serverNowMs } from "../../utils/request";
import { isLoggedIn, saveFamily, updateSessionProfile } from "../../utils/session";
import { setTabBarBlocked, syncTabBar } from "../../utils/tab-bar";

interface MetricView {
  value: number | string;
  label: string;
}

interface ReportDevicePageView {
  deviceId: string;
  deviceName: string;
  statusLabel: string;
  online: boolean;
  overview: MetricView[];
  quizMetrics: MetricView[];
  quizRates: MetricView[];
  restMetrics: MetricView[];
  unlocks: Array<{ id: string; timeRange: string; meta: string; statusLabel: string }>;
  hasUnlocks: boolean;
}

interface ReportData {
  loading: boolean;
  loadingText: string;
  toast: string;
  loaded: boolean;
  freeView: boolean;
  memberModal: boolean;
  copy: typeof APP_COPY.report;
  membershipHint: string;
  totals: {
    guardedMinutes: number;
    parentMinutes: number;
    stats: MetricView[];
    rates: MetricView[];
  } | null;
  devices: ReportDevicePageView[];
  hasDevices: boolean;
}

function buildDevicePageView(device: ReportDeviceView): ReportDevicePageView {
  const stats = APP_COPY.report.stats;
  return {
    deviceId: device.deviceId,
    deviceName: device.deviceName,
    statusLabel: device.statusLabel,
    online: device.online,
    overview: [
      { value: device.guardedMinutes, label: APP_COPY.report.deviceStats.guardedWatch },
      { value: device.parentMinutes, label: APP_COPY.report.deviceStats.parentWatch },
      { value: device.longestSessionMinutes, label: APP_COPY.report.deviceStats.longestSession },
    ],
    quizMetrics: [
      { value: device.quiz.gateTriggers, label: stats.gateTriggers },
      { value: device.quiz.completedGates, label: stats.completedGates },
      { value: device.quiz.attempts, label: stats.attempts },
      { value: device.quiz.correctAnswers, label: stats.correctAnswers },
      { value: device.quiz.firstTryCorrect, label: stats.firstTryCorrect },
      { value: device.quiz.rewardsGranted, label: stats.rewardsGranted },
      { value: device.quiz.rewardMinutes, label: stats.rewardMinutes },
    ],
    quizRates: [
      { value: device.quiz.completionRateLabel, label: stats.completionRate },
      { value: device.quiz.firstTryCorrectRateLabel, label: stats.firstTryCorrectRate },
      { value: device.quiz.averageAttemptsLabel, label: stats.averageAttempts },
    ],
    restMetrics: [
      { value: device.restCount, label: stats.restCount },
      { value: device.lockEvents, label: stats.lockEvents },
    ],
    unlocks: device.unlocks.map((unlock) => ({
      id: unlock.id,
      timeRange: unlock.timeRange,
      meta: unlock.meta,
      statusLabel: unlock.statusLabel,
    })),
    hasUnlocks: device.unlocks.length > 0,
  };
}

Page({
  data: {
    loading: true,
    loadingText: "正在加载…",
    toast: "",
    loaded: false,
    freeView: false,
    memberModal: false,
    copy: APP_COPY.report,
    membershipHint: "",
    totals: null,
    devices: [],
    hasDevices: false,
  } as ReportData,

  toastTimer: null as ReturnType<typeof setTimeout> | null,
  refreshing: false,
  family: null as FamilyDto | null,

  onShow() {
    if (!isLoggedIn()) {
      wx.reLaunch({ url: "/pages/welcome/index" });
      return;
    }
    syncTabBar(this, "report");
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
      if (!family.membership.active) {
        const status = formatMembershipStatus(family.membership, localOffsetMinutes());
        this.setData({
          freeView: true,
          membershipHint: status.expired ? "会员已到期，今日报告暂不可查看。" : "",
          totals: null,
          devices: [],
          hasDevices: false,
        });
        return;
      }
      try {
        const report = await api.getTodayReport();
        const view: ReportView = buildReportView(report, localOffsetMinutes(), serverNowMs());
        const stats = APP_COPY.report.stats;
        const devices = view.devices.map(buildDevicePageView);
        this.setData({
          freeView: false,
          membershipHint: "",
          totals: {
            guardedMinutes: view.totals.guardedMinutes,
            parentMinutes: view.totals.parentMinutes,
            stats: [
              { value: view.totals.quiz.gateTriggers, label: stats.gateTriggers },
              { value: view.totals.quiz.attempts, label: stats.attempts },
              { value: view.totals.quiz.correctAnswers, label: stats.correctAnswers },
              { value: view.totals.quiz.firstTryCorrect, label: stats.firstTryCorrect },
              { value: view.totals.quiz.rewardMinutes, label: stats.rewardMinutes },
              { value: view.totals.restCount, label: stats.restCount },
              { value: view.totals.lockEvents, label: stats.lockEvents },
              { value: view.totals.unlockCount, label: stats.unlockCount },
            ],
            rates: [
              { value: view.totals.quiz.completionRateLabel, label: stats.completionRate },
              {
                value: view.totals.quiz.firstTryCorrectRateLabel,
                label: stats.firstTryCorrectRate,
              },
              { value: view.totals.quiz.averageAttemptsLabel, label: stats.averageAttempts },
              { value: view.totals.quiz.rewardsGranted, label: stats.rewardsGranted },
            ],
          },
          devices,
          hasDevices: view.hasDevices,
        });
      } catch (error) {
        if (apiErrorCode(error) === "MEMBERSHIP_REQUIRED") {
          this.setData({ freeView: true, totals: null, devices: [], hasDevices: false });
        } else {
          const message = errorText(error);
          if (message) this.showToast(message);
        }
      }
    } catch (error) {
      const message = errorText(error);
      if (message) this.showToast(message);
    } finally {
      this.refreshing = false;
      this.setData({ loading: false, loaded: true });
    }
  },

  onOpenMember() {
    this.setData({ memberModal: true });
    setTabBarBlocked(this, true);
  },

  onCloseMember() {
    this.setData({ memberModal: false });
    setTabBarBlocked(this, false);
  },
});
