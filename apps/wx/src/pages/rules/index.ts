import {
  APP_COPY,
  FIELD_GROUPS,
  fieldGroupTitle,
  formatAgeTierLabel,
  formatModeName,
  formatRuleDescription,
  formatRuleSummary,
} from "../../core/copy";
import { errorText } from "../../core/errors";
import {
  isAgeTier,
  RULE_DESCRIPTIONS,
  RULE_LABELS,
  RULE_RANGES,
  validateRules,
} from "../../core/rules";
import type {
  AgeTier,
  FamilyDto,
  ManagedAppDto,
  Mode,
  RuleField,
  RuleParams,
  RulesDto,
} from "../../core/types";
import { api } from "../../utils/api";
import {
  isLoggedIn,
  pendingSyncForFamily,
  rememberPendingSync,
  saveFamily,
  updateSessionProfile,
} from "../../utils/session";

interface RuleFieldView {
  key: RuleField;
  label: string;
  description: string;
  value: number;
  locked: boolean;
  canMinus: boolean;
  canPlus: boolean;
}

interface RuleGroupView {
  key: string;
  title: string;
  fields: RuleFieldView[];
}

interface AgeChoiceView {
  tier: AgeTier;
  title: string;
  description: string;
  selected: boolean;
}

interface ManagedAppView {
  packageName: string;
  displayName: string;
  sourceLabel: string;
}

interface RulesData {
  loading: boolean;
  loadingText: string;
  toast: string;
  loaded: boolean;
  copy: typeof APP_COPY.rules;
  memberActive: boolean;
  memberExpired: boolean;
  mode: Mode;
  modeName: string;
  modeSummary: string;
  modeDescription: string;
  ageTier: AgeTier;
  ageTierLabel: string;
  ageChoices: AgeChoiceView[];
  groups: RuleGroupView[];
  validationErrors: string[];
  validationWarnings: string[];
  dirty: boolean;
  previewSummary: string;
  previewDescription: string;
  saveLabel: string;
  saveDisabled: boolean;
  offlineBanner: string;
  pendingBanner: string;
  managedApps: ManagedAppView[];
  managedAppsNote: string;
  memberModal: boolean;
  modeBusy: boolean;
  ageBusy: boolean;
  saving: boolean;
}

function buildAgeChoices(selected: AgeTier): AgeChoiceView[] {
  return [
    { tier: "3-5", title: "3–5 岁", description: "图画 + 语音读题，2–3 个大选项" },
    { tier: "6-8", title: "6–8 岁", description: "文字 + 图形，3 个选项，可听题" },
    { tier: "9-10", title: "9–10 岁", description: "文字为主，3–4 个选项" },
  ].map((item) => ({
    tier: item.tier as AgeTier,
    title: item.title,
    description: item.description,
    selected: item.tier === selected,
  }));
}

function buildGroups(rules: RuleParams, editable: boolean): RuleGroupView[] {
  return FIELD_GROUPS.map((group) => ({
    key: group.key,
    title: fieldGroupTitle(group.key),
    fields: group.fields.map((key) => {
      const range = RULE_RANGES[key];
      const value = rules[key];
      return {
        key,
        label: RULE_LABELS[key],
        description: RULE_DESCRIPTIONS[key],
        value,
        locked: !editable,
        canMinus: editable && value > range[0],
        canPlus: editable && value < range[1],
      };
    }),
  }));
}

Page({
  data: {
    loading: true,
    loadingText: "正在加载…",
    toast: "",
    loaded: false,
    copy: APP_COPY.rules,
    memberActive: false,
    memberExpired: false,
    mode: "challenge",
    modeName: "挑战模式",
    modeSummary: "",
    modeDescription: "",
    ageTier: "3-5",
    ageTierLabel: formatAgeTierLabel("3-5"),
    ageChoices: buildAgeChoices("3-5"),
    groups: [],
    validationErrors: [],
    validationWarnings: [],
    dirty: false,
    previewSummary: "",
    previewDescription: "",
    saveLabel: APP_COPY.rules.saved,
    saveDisabled: true,
    offlineBanner: "",
    pendingBanner: "",
    managedApps: [],
    managedAppsNote: APP_COPY.rules.managedAppsFreeNote,
    memberModal: false,
    modeBusy: false,
    ageBusy: false,
    saving: false,
  } as RulesData,

  toastTimer: null as ReturnType<typeof setTimeout> | null,
  refreshing: false,
  family: null as FamilyDto | null,
  rulesDto: null as RulesDto | null,
  draft: null as RuleParams | null,
  managedApps: null as ManagedAppDto[] | null,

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
      this.family = me.family;
      saveFamily(me.family);
      const rules = await api.getRules();
      let managedApps: ManagedAppDto[] | null = null;
      try {
        const managed = await api.getManagedApps();
        managedApps = managed.effective;
      } catch {
        managedApps = null;
      }
      this.rulesDto = rules;
      this.managedApps = managedApps;
      this.draft = { ...(me.family.membership.active ? rules.storedRules : rules.rules) };
      this.applyView();
    } catch (error) {
      const message = errorText(error);
      if (message) this.showToast(message);
    } finally {
      this.refreshing = false;
      this.setData({ loading: false, loaded: true });
    }
  },

  applyView() {
    const family = this.family;
    const rulesDto = this.rulesDto;
    const draft = this.draft;
    if (!family || !rulesDto || !draft) return;
    const memberActive = family.membership.active && rulesDto.editable;
    const shown: RuleParams = memberActive ? draft : rulesDto.rules;
    const mode = rulesDto.mode;
    const validation = memberActive ? validateRules(draft) : rulesDto.validation;
    const devices = family.devices;
    const allOffline = devices.length > 0 && devices.every((device) => !device.online);
    const someOffline = devices.length > 0 && devices.some((device) => !device.online);
    const dirty = memberActive && JSON.stringify(draft) !== JSON.stringify(rulesDto.storedRules);
    const saving = this.data.saving;
    let saveLabel: string;
    if (saving) {
      saveLabel = "保存中…";
    } else if (!dirty) {
      saveLabel = allOffline ? APP_COPY.rules.savedWaiting : APP_COPY.rules.saved;
    } else if (!validation.ok) {
      saveLabel = APP_COPY.rules.saveFixFirst;
    } else {
      saveLabel = allOffline ? APP_COPY.rules.saveOffline : APP_COPY.rules.save;
    }
    const managedApps: ManagedAppView[] = (this.managedApps ?? []).map((app) => ({
      packageName: app.packageName,
      displayName: app.displayName,
      sourceLabel:
        app.source === "custom" ? APP_COPY.rules.sourceCustom : APP_COPY.rules.sourceBuiltin,
    }));
    this.setData({
      memberActive,
      memberExpired: family.membership.plan === "member" && !family.membership.active,
      mode,
      modeName: formatModeName(mode),
      modeSummary: formatRuleSummary(mode, shown),
      modeDescription: formatRuleDescription(mode, shown),
      ageTier: family.ageTier,
      ageTierLabel: formatAgeTierLabel(family.ageTier),
      ageChoices: buildAgeChoices(family.ageTier),
      groups: buildGroups(shown, memberActive),
      validationErrors: validation.errors,
      validationWarnings: validation.warnings,
      dirty,
      previewSummary: formatRuleSummary(mode, draft),
      previewDescription: formatRuleDescription(mode, draft),
      saveLabel,
      saveDisabled: !memberActive || !dirty || !validation.ok || saving,
      offlineBanner: someOffline ? APP_COPY.rules.offlineBanner : "",
      pendingBanner: pendingSyncForFamily(family) ? APP_COPY.home.pendingSyncBanner : "",
      managedApps,
      managedAppsNote: memberActive
        ? APP_COPY.rules.managedAppsMemberNote
        : APP_COPY.rules.managedAppsFreeNote,
    });
  },

  onStepRule(event: WechatMiniprogram.TouchEvent) {
    if (!this.data.memberActive || !this.draft) return;
    const key = event.currentTarget.dataset.key as RuleField | undefined;
    const delta = Number(event.currentTarget.dataset.delta);
    if (!key || !Number.isFinite(delta)) return;
    const range = RULE_RANGES[key];
    if (!range) return;
    const next = Math.max(range[0], Math.min(range[1], this.draft[key] + delta));
    this.draft = { ...this.draft, [key]: next };
    this.applyView();
  },

  onSwitchMode(event: WechatMiniprogram.TouchEvent) {
    const mode = event.currentTarget.dataset.mode as string | undefined;
    if ((mode !== "challenge" && mode !== "gentle") || mode === this.data.mode) return;
    if (this.data.modeBusy) return;
    const family = this.family;
    const currentRules = this.rulesDto;
    if (!family || !currentRules) return;
    const wasDirty = this.data.dirty;
    const preservedDraft = this.draft ? { ...this.draft } : null;
    this.setData({ modeBusy: true });
    void (async () => {
      try {
        const response = await api.updateRules({ mode });
        rememberPendingSync(family.id, response.epoch, response.devices);
        this.rulesDto = response.rules;
        if (family.membership.active) {
          this.draft =
            wasDirty && preservedDraft ? preservedDraft : { ...response.rules.storedRules };
        } else {
          this.draft = { ...response.rules.rules };
        }
        const updatedFamily: FamilyDto = {
          ...family,
          mode: response.rules.mode,
          rules: response.rules.rules,
          epoch: response.epoch,
        };
        this.family = updatedFamily;
        saveFamily(updatedFamily);
        this.applyView();
        const offline =
          response.devices.length > 0 && response.devices.every((effect) => !effect.online);
        const label = `${APP_COPY.rules.modeSwitchPrefix}${formatModeName(mode)}`;
        this.showToast(offline ? APP_COPY.rules.savedOfflineToast : label);
      } catch (error) {
        this.showToast(errorText(error));
      } finally {
        this.setData({ modeBusy: false });
      }
    })();
  },

  onChangeAge(event: WechatMiniprogram.TouchEvent) {
    const tier = event.currentTarget.dataset.tier as string | undefined;
    if (!isAgeTier(tier) || tier === this.data.ageTier || this.data.ageBusy) return;
    const family = this.family;
    if (!family) return;
    const offline = family.devices.length > 0 && family.devices.every((device) => !device.online);
    this.setData({ ageBusy: true });
    void (async () => {
      try {
        const updated = await api.updateFamily({ ageTier: tier });
        this.family = updated;
        saveFamily(updated);
        this.applyView();
        this.showToast(offline ? APP_COPY.rules.ageSaveOfflineToast : APP_COPY.rules.ageSavedToast);
      } catch (error) {
        this.showToast(errorText(error));
      } finally {
        this.setData({ ageBusy: false });
      }
    })();
  },

  onSaveRules() {
    if (!this.data.memberActive || !this.draft || this.data.saving) return;
    if (!this.data.dirty) return;
    const validation = validateRules(this.draft);
    if (!validation.ok) {
      this.showToast(validation.errors.join("；"));
      this.applyView();
      return;
    }
    const family = this.family;
    if (!family) return;
    const payload = { ...this.draft };
    this.setData({ saving: true });
    void (async () => {
      try {
        const response = await api.updateRules({ rules: payload });
        rememberPendingSync(family.id, response.epoch, response.devices);
        this.rulesDto = response.rules;
        this.draft = { ...response.rules.storedRules };
        const updatedFamily: FamilyDto = {
          ...family,
          mode: response.rules.mode,
          rules: response.rules.rules,
          epoch: response.epoch,
        };
        this.family = updatedFamily;
        saveFamily(updatedFamily);
        const offline =
          response.devices.length > 0 && response.devices.every((effect) => !effect.online);
        this.setData({ saving: false });
        this.applyView();
        this.showToast(offline ? APP_COPY.rules.savedOfflineToast : APP_COPY.rules.savedToast);
      } catch (error) {
        this.setData({ saving: false });
        this.applyView();
        this.showToast(errorText(error));
      }
    })();
  },

  onOpenMember() {
    this.setData({ memberModal: true });
  },

  onCloseMember() {
    this.setData({ memberModal: false });
  },
});
