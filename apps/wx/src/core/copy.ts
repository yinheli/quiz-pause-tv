import { AGE_TIER_LABELS } from "./rules";
import type { AgeTier, Mode, RuleParams } from "./types";

export const APP_COPY = {
  appName: "答题续看",
  parentAppLabel: "家长端",
  privacyNote: "由家长或监护人完成授权与设置。我们只收集守护所需的数据，无广告、无第三方追踪。",
  welcome: {
    title: "孩子的动画片，",
    titleAccent: "不用硬关。",
    subtitle:
      "给 3–10 岁孩子的电视时间守护：到点了，电视会先暂停，孩子答一道小题，自己争取再看十分钟；真正的底线，由你设好的硬上限守住。",
    demoVideo: "动画片",
    demoClock: "今天已看 10:00 / 30:00",
    demoCaption: "看满 10 分钟，屏幕会停一下",
    pointRemote: "家长可远程临时解除",
    pointPrivacy: "无广告、无追踪",
    loginButton: "微信授权登录",
  },
  createFamily: {
    title: "孩子的信息",
    lead: "年龄档决定答题卡是图画、文字还是语音读题，之后可以随时修改。",
    nicknameLabel: "孩子的昵称（可不填）",
    nicknamePlaceholder: "比如：果果",
    ageLabel: "选择年龄档",
    submitButton: "创建家庭",
    saveEditButton: "保存修改",
    fineprint: "孩子昵称和年龄档只用于答题呈现与规则。",
    missingAgeToast: "请先选择年龄档。",
  },
  bind: {
    title: "绑定电视",
    lead: "在电视上打开「答题续看」并停在绑定页，选择扫码或输入配对码完成绑定。",
    refreshHint: "电视刷新二维码或配对码后，旧码会立即失效，请重新获取。",
    modeScan: "扫码绑定",
    modeCode: "配对码",
    scanTitle: "扫描电视上的二维码",
    scanLead: "对准电视屏幕上的小程序码",
    scanButton: "扫码绑定电视",
    scanFailToast: "扫码没有成功，请改用 6 位配对码。",
    codeTitle: "输入 6 位配对码",
    codeLead: "输入电视屏幕上显示的 6 位数字",
    codePlaceholder: "6 位数字",
    codeButton: "查找电视",
    missingCodeToast: "请输入电视上显示的 6 位配对码。",
    foundTitle: "发现电视",
    foundPairCodeLabel: "配对码",
    foundExpiresLabel: "绑定码有效期",
    validityNote: "绑定码 10 分钟内有效",
    confirmButtonPrefix: "确认绑定",
    resetButton: "换一种方式",
    offlineNote: "电视当前离线，暂时不能完成绑定。等电视联网后再试。",
  },
  home: {
    defaultRulesTitle: "默认规则",
    viewRules: "查看规则",
    offlineBanner: "电视离线：暂时不能远程解除或锁定，修改规则也会等联网后生效。",
    pendingSyncBanner: "有修改等待同步：电视联网后会自动生效。",
    suspendedBanner: "会员已到期，请续费：这台电视已暂停守护，已绑定关系保留。",
    templateTitle: "默认规则",
    controlTitle: "家长控制",
    unlockButton: "临时解除",
    currentModeTitle: "当前模式",
    memberCustomTag: "会员自定义",
    viewOrEditRules: "查看或修改规则",
    todayRecordTitle: "今日记录",
    recentUnlockEmpty: "今天还没有临时解除记录",
    parentAuthTodayPrefix: "今日家长授权时长",
    parentAuthTodaySuffix: "分钟（不计入孩子额度）",
    bypassTitle: "家长授权中",
    bypassDesc: "到期会自动恢复孩子的规则；这段时间单独记为家长授权时长，不计入孩子的今日额度。",
    extend: "延长时间",
    endEarly: "提前结束",
    remainingLabel: "剩余授权",
    untilLabel: "至",
    todayStatsChallenge: ["答题触发", "作答次数", "奖励分钟"] as const,
    todayStatsGentle: ["休息次数", "今日已看", "每日上限"] as const,
    modeFootPrefix: "今天最多",
  },
  rules: {
    title: "规则设置",
    lead: "修改后约 5 秒生效；如果今天已看时长超过新规则，会立刻按新规则重新判定。",
    offlineBanner: "电视离线中：修改会先保存，等电视联网后生效。",
    offlineUnlockNote: "电视离线中：现在不能远程解除，修改会等联网后生效。",
    modeTitle: "模式",
    freeModeTag: "免费预设可切换",
    memberModeTag: "会员可自定义数值",
    modeOptions: {
      challenge: "挑战模式",
      gentle: "温馨提醒",
    },
    ageTitle: "孩子的年龄档",
    ageTag: "随时可改",
    ageNote: "年龄档决定答题卡的图画、文字和读题方式；下一题起生效。",
    valuesTitle: "规则数值",
    freeValuesTag: "只读",
    memberValuesTag: "会员 · 可调整",
    freeValuesNote: "免费版使用预设规则。会员可以自己调整这些数值；点任意一项可以查看会员权益。",
    memberValuesNote: "数值按 5 分钟为一档调整；保存后会立即按新规则重新判定。",
    groupChallenge: "挑战模式数值",
    groupGentle: "温馨提醒数值",
    groupShared: "每日绝对硬上限",
    previewTitle: "保存前预览",
    previewRuleNote: "保存后立即生效；如果今天已看时长超过新规则，会立刻按新规则重新判定。",
    save: "保存并生效",
    saveOffline: "保存（联网后生效）",
    saved: "已保存并生效",
    savedWaiting: "已保存，等待联网",
    saveFixFirst: "请先修正规则",
    saveDisabled: "保存并生效",
    memberEntryButton: "了解会员自定义",
    managedAppsTitle: "受管视频应用",
    managedAppsTag: "当前生效",
    managedAppsFreeNote: "默认已内置主流电视视频应用；会员可自定义增删。",
    managedAppsMemberNote:
      "当前生效的受管视频应用（内置 + 会员自定义）；自定义界面将在后续版本开放。",
    managedAppsEmpty: "还没有可用的受管视频应用。",
    sourceBuiltin: "内置",
    sourceCustom: "自定义",
  },
  device: {
    title: "电视设置",
    lead: "这些设置只对这台电视生效。",
    behaviorTitle: "电视端行为",
    strictTitle: "到点强制全屏锁定",
    strictDesc:
      "默认关闭。开启后，当天达到绝对硬上限时，电视会进入全屏锁定，即使离开视频 App 也会继续显示。",
    renameTitle: "修改电视名称",
    renameLead: "给这台电视起个好记的名字，多台电视时更容易区分。",
    renameLabel: "电视名称",
    renamePlaceholder: "比如：客厅电视、卧室电视",
    renameSave: "保存名称",
    renameSaving: "正在保存名称…",
    renameCancel: "取消",
    renameSavedToast: "已更新电视名称",
    unbindButton: "解绑这台电视",
    unbindHint: "解绑后电视回到未绑定引导页，并清除本地配置与观看记录。",
    unbindTitle: "解绑这台电视？",
    unbindBodyPrefix: "解绑后「",
    unbindBodySuffix: "」会回到未绑定引导页，不再计时、弹题或锁屏，本地配置和观看记录会被清除。",
    unbindActiveUnlockNote: "正在进行的临时解除也会一起结束。",
    unbindKeep: "先不解除",
    unbindConfirm: "解绑电视",
    missingDevice: "这台电视已解绑或不存在。",
    backButton: "返回",
  },
  lock: {
    forceLockButton: "立即锁定",
    forceLockedPill: "家长已立即锁定 · 计时暂停",
    forceLockHint: "立即锁定会暂停电视与计时，解除后按当前规则继续，不会增加孩子的可用时长。",
    forceLockRuleLockedNote:
      "今日额度已用完，电视已按规则停止播放；立即锁定会再强制暂停电视，解除后仍按当天规则处理。",
    forceLockDuringUnlockHint:
      "立即锁定会先结束本次家长授权，再暂停电视与计时；解除后按孩子当前规则继续。",
    forceLockDuringUnlockButton: "结束授权并立即锁定",
    releaseForceLockButton: "解除锁定",
    forceLockActiveTag: "已锁定",
    forceLockActiveDesc:
      "电视当前已被家长立即锁定，计时暂停；解除后按当前规则继续，不会额外增加时长。",
    forceLockOffline: "电视当前离线，现在不能立即锁定。",
  },
  unlock: {
    titleNew: "临时解除",
    titleExtend: "延长临时解除",
    leadNew: "解除后电视暂时不受规则限制，到期自动恢复。这段时间单独记录，不计入孩子的今日额度。",
    leadExtend: "延长后到期时间会顺延；家长授权时长单独记录，不计入孩子的今日额度。",
    customChip: "自定义",
    freeNote: "免费版可选 15 / 30 / 60 分钟；会员可自定义时长。",
    offlineBanner: "电视当前离线，现在不能远程解除。等电视重新连上网络后再试。",
    submitting: "正在发送到电视…",
    confirmNewPrefix: "解除",
    confirmExtendPrefix: "再延长",
    minuteUnit: "分钟",
    fineprint: "到期后按孩子当前的规则重新判定；可随时提前结束。",
    activeRemainingPrefix: "当前授权剩余",
    activeUntilPrefix: "至",
    endConfirmTitle: "提前结束临时解除？",
    endConfirmBody: "结束后会马上按孩子的规则重新判定；如果今天额度已用完，电视会重新锁定。",
    endConfirmKeep: "继续授权",
    endConfirmEnd: "提前结束",
    offlineToast: "电视当前离线，现在不能远程解除。等电视重新连上网络后再试。",
  },
  report: {
    title: "观看报告",
    freeLead: "历史报告是会员功能。免费版也可以在首页看到今天的状态、答题次数和临时解除入口。",
    freeBenefits: [
      "按日 / 周 / 月看受守护观看与家长授权时长",
      "答题触发、作答、一次答对与奖励时长",
      "休息倒计时、锁定触发与临时解除记录",
      "多台电视可按设备查看（会员）",
    ],
    freeButton: "了解会员权益",
    freeFineprint: "历史报告为会员功能，可在「我的」查看会员说明。",
    memberTitle: "今日报告",
    memberLead: "以下是今天的数据，多日趋势和周报接入云端后展示。",
    guardedWatch: "受守护观看",
    parentWatch: "家长授权时长",
    stats: {
      gateTriggers: "答题触发",
      completedGates: "答题完成",
      attempts: "作答次数",
      correctAnswers: "答对题数",
      firstTryCorrect: "一次答对",
      rewardMinutes: "奖励时长（分钟）",
      rewardsGranted: "奖励获得次数",
      restCount: "休息次数",
      lockEvents: "锁定触发",
      unlockCount: "临时解除",
      completionRate: "答题完成率",
      firstTryCorrectRate: "一次答对率",
      averageAttempts: "平均尝试次数",
    },
    quizSectionTitle: "答题统计",
    unlockRecordsTitle: "临时解除记录",
    unlockRecordsEmpty: "今天还没有临时解除记录。",
    deviceStats: {
      guardedWatch: "受守护观看",
      parentWatch: "家长授权时长",
      longestSession: "单次观看最长",
    },
    trendTitle: "按日 / 周 / 月趋势",
    trendNote: "多日账本、按设备筛选与周报订阅消息接入后在这里展示（后续版本开放）。",
    fineprint: "家长授权时长单独统计，不计入孩子的当日额度。",
    noDevices: "今天还没有电视数据。",
    online: "在线",
    offline: "离线",
    minuteUnit: "分钟",
  },
  me: {
    memberStatusTitle: "会员状态",
    myDevicesTitle: "我的电视",
    myDevicesCountSuffix: "台",

    bindAnother: "＋ 绑定另一台电视",
    bindFirst: "＋ 绑定电视",
    devicesNote: "免费版可绑定 1 台电视；会员可绑定多台，共享同一份规则与年龄档。",
    noDevices: "还没有绑定电视。",
    boundariesEntry: "守护范围与边界",
    privacyEntry: "隐私与说明",
    privacyFooter: "无广告、无第三方追踪；只收集守护所需的观看、答题与设备在线数据。",
    logout: "退出登录",
    memberButton: "了解会员权益",
    memberModalContext: "免费版只能绑定 1 台电视；会员可绑定多台。",
    logoutTitle: "退出登录？",
    logoutBody: "退出后需要重新登录，电视上的守护不受影响。",
    logoutCancel: "取消",
    logoutConfirm: "退出登录",
  },
  member: {
    title: "答题续看会员",
    lead: "会员可自定义规则、绑定多台电视并查看完整报告。",
    benefits: [
      "自定义挑战 / 温馨模式全部规则数值",
      "自定义受管视频应用列表（后续版本开放界面）",
      "绑定多台电视，规则共享、账本独立",
      "完整观看报告、答题与临时解除记录",
    ],
    subscriptionLabel: "订阅",
    subscriptionValue: "按周期开通",
    subscriptionNote: "价格待定 · 未接入支付",
    lifetimeLabel: "买断",
    lifetimeValue: "一次开通",
    lifetimeNote: "价格待定 · 未接入支付",
    noPaymentNote: "会员开通暂未开放：当前阶段不接入支付，价格与套餐以正式上线为准。",
    downgradeNote:
      "免费版或会员到期后，自定义数值与应用列表会保留但不生效，运行时回到当前模式的免费预设；已绑定的多台电视保留绑定，多出的电视显示「会员已到期，请续费」。",
    expiredDetail:
      "自定义规则数值与应用列表保留但不生效；已绑定电视仅首台继续守护，多出的电视显示「会员已到期，请续费」，重新开通后恢复。",
    close: "知道了",
  },
  boundaries: {
    title: "守护范围与边界",
    lead: "下面是答题续看能做的和做不到的。它不是不可绕过的系统锁，也无法防止下面这些操作。",
    canTitle: "能守护的",
    canList: [
      "识别受管视频应用，只在这些应用前台播放时计时",
      "到点弹出答题或休息倒计时；到达绝对硬上限后锁屏",
      "家长在手机上临时解除，到期自动恢复并重新判定",
      "孩子离开视频、按 HOME 或息屏后暂停计时",
    ],
    cannotTitle: "不能防止的",
    cannotList: [
      "强制停止应用、卸载、清除应用数据、恢复出厂设置",
      "在系统设置里关闭悬浮窗或使用情况权限",
      "HDMI 输入、机顶盒直播画面与投屏内容无法识别和计时",
    ],
    adviceTitle: "给家长的建议",
    advice:
      "在电视上保留权限并开启自启动；看到小程序提示离线时，回到电视重新打开一次「答题续看」。真正的健康底线来自你们和孩子一起约定的规则。",
  },
  privacy: {
    title: "隐私与说明",
    lead: "答题续看由家长或监护人完成授权与设置，只收集守护所必需的数据。",
    noAdsTitle: "无广告、无第三方追踪",
    noAdsBody: "家长端与电视端不接入广告，也不接入面向儿童的第三方追踪或分析 SDK。",
    dataTitle: "只收集守护所需的数据",
    dataList: [
      "家长账号标识与显示名（开发阶段使用本机开发账号）",
      "孩子的昵称与年龄档，用于答题呈现与规则",
      "电视设备名称、型号、系统与应用版本、在线状态与绑定时间",
      "受守护观看时长、答题记录、奖励与休息/锁定事件",
      "家长修改的规则、模式与临时解除记录",
    ],
    notCollect:
      "不采集通讯录、位置、麦克风或设备串号；扫码绑定仅读取电视上显示的绑定二维码，不保存相机画面。",
    usageTitle: "数据如何使用与保存",
    usageBody:
      "这些数据用于计时、答题、规则判定、家长查看今日报告与设备在线状态。明细账本默认保留不超过 12 个月。",
    guardianTitle: "家长授权与孩子隐私",
    guardianBody:
      "孩子不创建独立账号；家长或监护人负责完成授权与设置。解绑电视后，电视回到未绑定引导页并停止守护。",
    deletionTitle: "解绑与数据删除",
    deletionBody:
      "解绑电视可在「我的」中操作。账号注销与关联数据删除入口暂未开放，将在正式上线前提供；当前开发阶段仅用于验证守护流程。",
    devNote: "当前为开发阶段版本（测试号与开发登录），正式上线前会更新本说明。",
  },
};

export const RULE_COPY = {
  modeNames: {
    challenge: "挑战模式",
    gentle: "温馨提醒",
  },
  modeNamesWithSuffix: {
    challenge: "挑战模式",
    gentle: "温馨提醒模式",
  },
  lockedPill: "今天已锁定 · 明天再来",
  lockedTitle: "今天已经看够了",
  unlockedTitle: "今天已经看了",
} as const;

export function formatModeName(mode: Mode): string {
  return RULE_COPY.modeNames[mode];
}

export function formatModeNameWithSuffix(mode: Mode): string {
  return RULE_COPY.modeNamesWithSuffix[mode];
}

export function formatRuleSummary(mode: Mode, rules: RuleParams): string {
  if (mode === "gentle") {
    return `每天最多 ${rules.H} 分钟，每看 ${rules.R} 分钟休息 ${rules.T} 分钟`;
  }
  return `每天最多 ${rules.H} 分钟，每看 ${rules.S} 分钟答一题，答对加 ${rules.B} 分钟`;
}

export function formatRuleDescription(mode: Mode, rules: RuleParams): string {
  if (mode === "gentle") {
    return `不答题。每看满 ${rules.R} 分钟进入 ${rules.T} 分钟休息倒计时，结束后自动继续；到 ${rules.H} 分钟当天停止。`;
  }
  return `每天先有 ${rules.D} 分钟，答对一题加 ${rules.B} 分钟，最多累计到 ${rules.H} 分钟。`;
}

export function formatModeRuleCardLine(mode: Mode, rules: RuleParams): string {
  if (mode === "gentle") {
    return `每看 ${rules.R} 分钟，休息 ${rules.T} 分钟`;
  }
  return `每看 ${rules.S} 分钟，答一题再继续`;
}

export function formatAgeTierLabel(tier: AgeTier): string {
  return AGE_TIER_LABELS[tier];
}

export const FIELD_GROUPS: ReadonlyArray<{
  key: "challenge" | "gentle" | "shared";
  title: string;
  fields: ReadonlyArray<"D" | "S" | "B" | "H" | "R" | "T">;
}> = [
  { key: "challenge", title: APP_COPY.rules.groupChallenge, fields: ["D", "S", "B"] },
  { key: "gentle", title: APP_COPY.rules.groupGentle, fields: ["R", "T"] },
  { key: "shared", title: APP_COPY.rules.groupShared, fields: ["H"] },
];

export function fieldGroupTitle(key: "challenge" | "gentle" | "shared"): string {
  if (key === "challenge") return APP_COPY.rules.groupChallenge;
  if (key === "gentle") return APP_COPY.rules.groupGentle;
  return APP_COPY.rules.groupShared;
}

export const DEVICE_NAME_MAX_LENGTH = 20;

export interface DeviceNameValidationResult {
  ok: boolean;
  name: string;
  error: string | null;
}

export function validateDeviceName(input: unknown): DeviceNameValidationResult {
  if (typeof input !== "string") {
    return { ok: false, name: "", error: "请输入电视名称。" };
  }
  const name = input.trim();
  if (name.length === 0) {
    return { ok: false, name: "", error: "请输入电视名称。" };
  }
  if (name.length > DEVICE_NAME_MAX_LENGTH) {
    return {
      ok: false,
      name,
      error: `电视名称最多 ${DEVICE_NAME_MAX_LENGTH} 个字。`,
    };
  }
  return { ok: true, name, error: null };
}
