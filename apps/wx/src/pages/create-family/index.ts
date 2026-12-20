import { APP_COPY } from "../../core/copy";
import { apiErrorCode, errorText } from "../../core/errors";
import { AGE_TIER_CHOICES, AGE_TIERS, isAgeTier } from "../../core/rules";
import type { AgeTier, FamilyDto } from "../../core/types";
import { api } from "../../utils/api";
import {
  clearFamilyDraft,
  getSession,
  isLoggedIn,
  loadFamilyDraft,
  openLandingForFamily,
  saveFamily,
  saveFamilyDraft,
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

const DEFAULT_AGE_TIER = AGE_TIERS[0];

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
    ageTier: DEFAULT_AGE_TIER,
    ageChoices: buildChoices(DEFAULT_AGE_TIER),
    canSubmit: true,
    submitLabel: APP_COPY.createFamily.submitButton,
    fineprint: APP_COPY.createFamily.fineprint,
    missingAgeToast: APP_COPY.createFamily.missingAgeToast,
  } as CreateFamilyData,

  toastTimer: null as ReturnType<typeof setTimeout> | null,
  checkedExisting: false,
  submitting: false,
  editing: false,

  applyEditMode(family: FamilyDto) {
    this.editing = true;
    this.setData({
      nickname: family.childNickname ?? "",
      ageTier: family.ageTier,
      ageChoices: buildChoices(family.ageTier),
      canSubmit: true,
      submitLabel: APP_COPY.createFamily.saveEditButton,
    });
  },

  onLoad() {
    const draft = loadFamilyDraft();
    this.setData({
      nickname: draft.nickname,
      ageTier: DEFAULT_AGE_TIER,
      ageChoices: buildChoices(DEFAULT_AGE_TIER),
      canSubmit: true,
    });
  },

  onShow() {
    if (!isLoggedIn()) {
      wx.reLaunch({ url: "/pages/welcome/index" });
      return;
    }
    const family = getSession()?.family ?? null;
    if (family) {
      this.applyEditMode(family);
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
        saveFamily(me.family);
        clearFamilyDraft();
        this.applyEditMode(me.family);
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
    this.setData({ loading: true, loadingText: this.editing ? "正在保存…" : "正在创建家庭…" });
    try {
      const nickname = this.data.nickname.trim();
      if (this.editing) {
        const updated = await api.updateFamily({
          childNickname: nickname.length > 0 ? nickname : null,
          ageTier: this.data.ageTier,
        });
        saveFamily(updated);
        clearFamilyDraft();
        openLandingForFamily(updated);
        return;
      }
      const family: FamilyDto = await api.createFamily({
        childNickname: nickname.length > 0 ? nickname : null,
        ageTier: this.data.ageTier,
      });
      saveFamily(family);
      clearFamilyDraft();
      openLandingForFamily(family);
    } catch (error) {
      if (apiErrorCode(error) === "FAMILY_EXISTS") {
        try {
          const me = await api.me();
          updateSessionProfile(me.parent, me.family);
          clearFamilyDraft();
          if (me.family) {
            openLandingForFamily(me.family);
          } else {
            wx.reLaunch({ url: "/pages/me/index" });
          }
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
