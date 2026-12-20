import { APP_COPY } from "../../core/copy";
import { apiErrorCode, errorText } from "../../core/errors";
import { AGE_TIER_CHOICES, isAgeTier } from "../../core/rules";
import type { AgeTier, FamilyDto } from "../../core/types";
import { api } from "../../utils/api";
import {
  clearFamilyDraft,
  isLoggedIn,
  loadFamilyDraft,
  saveFamily,
  saveFamilyDraft,
  setFlash,
  updateSessionProfile,
} from "../../utils/session";

interface AgeChoiceView {
  tier: AgeTier;
  title: string;
  description: string;
  selected: boolean;
}

interface CreateFamilyData {
  loading: boolean;
  loadingText: string;
  toast: string;
  copy: typeof APP_COPY.createFamily;
  nickname: string;
  ageTier: string;
  ageChoices: AgeChoiceView[];
  canSubmit: boolean;
  submitLabel: string;
  fineprint: string;
  missingAgeToast: string;
}

function buildChoices(selected: string): AgeChoiceView[] {
  return AGE_TIER_CHOICES.map((choice) => ({
    tier: choice.tier,
    title: choice.title,
    description: choice.description,
    selected: choice.tier === selected,
  }));
}

Page({
  data: {
    loading: false,
    loadingText: "加载中…",
    toast: "",
    copy: APP_COPY.createFamily,
    nickname: "",
    ageTier: "",
    ageChoices: buildChoices(""),
    canSubmit: false,
    submitLabel: APP_COPY.createFamily.submitButton,
    fineprint: APP_COPY.createFamily.fineprint,
    missingAgeToast: APP_COPY.createFamily.missingAgeToast,
  } as CreateFamilyData,

  toastTimer: null as ReturnType<typeof setTimeout> | null,
  checkedExisting: false,
  submitting: false,

  onLoad() {
    const draft = loadFamilyDraft();
    const ageTier = isAgeTier(draft.ageTier) ? draft.ageTier : "";
    this.setData({
      nickname: draft.nickname,
      ageTier,
      ageChoices: buildChoices(ageTier),
      canSubmit: Boolean(ageTier),
    });
  },

  onShow() {
    if (!isLoggedIn()) {
      wx.reLaunch({ url: "/pages/welcome/index" });
      return;
    }
    if (!this.checkedExisting) {
      this.checkedExisting = true;
      void this.checkExistingFamily();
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

  async checkExistingFamily() {
    this.setData({ loading: true, loadingText: "加载中…" });
    try {
      const me = await api.me();
      updateSessionProfile(me.parent, me.family);
      if (me.family) {
        clearFamilyDraft();
        wx.reLaunch({ url: "/pages/home/index" });
        return;
      }
    } catch (error) {
      this.showToast(errorText(error));
    } finally {
      this.setData({ loading: false });
    }
  },

  onNicknameInput(event: WechatMiniprogram.Input) {
    const nickname = event.detail.value;
    this.setData({ nickname });
    saveFamilyDraft({ nickname, ageTier: this.data.ageTier });
  },

  onPickAge(event: WechatMiniprogram.TouchEvent) {
    const tier = event.currentTarget.dataset.tier as string | undefined;
    if (!isAgeTier(tier)) return;
    const ageTier = tier;
    this.setData({
      ageTier,
      ageChoices: buildChoices(ageTier),
      canSubmit: Boolean(ageTier),
    });
    saveFamilyDraft({ nickname: this.data.nickname, ageTier });
  },

  async onSubmit() {
    if (this.submitting) return;
    if (!isAgeTier(this.data.ageTier)) {
      this.showToast(this.data.missingAgeToast);
      return;
    }
    if (!isLoggedIn()) {
      wx.reLaunch({ url: "/pages/welcome/index" });
      return;
    }
    this.submitting = true;
    this.setData({ loading: true, loadingText: "正在创建家庭…" });
    try {
      const nickname = this.data.nickname.trim();
      const family: FamilyDto = await api.createFamily({
        childNickname: nickname.length > 0 ? nickname : null,
        ageTier: this.data.ageTier,
      });
      saveFamily(family);
      clearFamilyDraft();
      setFlash(APP_COPY.createFamily.createdToast);
      wx.reLaunch({ url: "/pages/home/index" });
    } catch (error) {
      if (apiErrorCode(error) === "FAMILY_EXISTS") {
        try {
          const me = await api.me();
          updateSessionProfile(me.parent, me.family);
          clearFamilyDraft();
          wx.reLaunch({ url: me.family ? "/pages/home/index" : "/pages/me/index" });
          return;
        } catch (recoverError) {
          this.showToast(errorText(recoverError));
          return;
        }
      }
      this.showToast(errorText(error));
    } finally {
      this.submitting = false;
      this.setData({ loading: false });
    }
  },
});
