export type Mode = "challenge" | "gentle";
export type AgeTier = "3-5" | "6-8" | "9-10";

export type LockReason = "hardcap" | "bypass";
export type MembershipPlan = "free" | "member";
export type QuestionLevel = "normal" | "easy";
export type OptionStyle = "icons" | "numeric" | "text";

export interface RuleParams {
  D: number;
  S: number;
  B: number;
  H: number;
  R: number;
  T: number;
}

export type RuleField = keyof RuleParams;

export interface RuleValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

export interface ApiErrorCode {
  code: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    requestId?: string;
  };
}

export interface ParentDto {
  id: string;
  displayName: string;
  createdAt: string;
}

export interface MembershipDto {
  plan: MembershipPlan;
  active: boolean;
  expiresAt: string | null;
  updatedAt: string;
}

export interface DeviceRuntimeSummaryDto {
  day: string;
  watchedSeconds: number;
  parentSeconds: number;
  allowedSeconds: number;
  remainingSeconds: number;
  continuousSeconds: number;
  k: number;
  locked: boolean;
  lockReason: LockReason | null;
  gateOpen: boolean;
  gateSuspended: boolean;
  restActive: boolean;
  restEndsAt: string | null;
  gateTriggers: number;
  attempts: number;
  correctAnswers: number;
  firstTryCorrect: number;
  rewardMinutes: number;
  reminderCount: number;
  lockEvents: number;
}

export type UnlockStatus = "active" | "expired" | "ended";

export interface UnlockRecordDto {
  id: string;
  deviceId: string;
  familyId: string;
  status: UnlockStatus;
  minutes: number;
  startedAt: string;
  endsAt: string;
  endedAt: string | null;
  endedEarly: boolean;
  createdByParentId: string;
  extensionCount: number;
}

export interface DeviceForceLockDto {
  revision: number;
  active: boolean;
  lockId: string | null;
  startedAt: string | null;
}

export type GuardStatus = "watching" | "not_watching" | "screen_off" | "screensaver";

export interface DeviceSummaryDto {
  id: string;
  name: string;
  model: string | null;
  androidVersion: string | null;
  appVersion: string | null;
  boundAt: string;
  lastSeenAt: string | null;
  online: boolean;
  guardStatus: GuardStatus | null;
  guarded: boolean;
  suspendReason: "membership_expired" | null;
  appliedEpoch: number | null;
  strictLockEnabled: boolean;
  forceLock: DeviceForceLockDto;
  today: DeviceRuntimeSummaryDto | null;
  activeUnlock: UnlockRecordDto | null;
}

export interface UpdateStrictLockRequest {
  enabled: boolean;
}

export interface DeviceLockResponse {
  device: DeviceSummaryDto;
  forceLock?: DeviceForceLockDto;
  serverTime: string;
}

export interface UpdateDeviceNameRequest {
  name: string;
}

export interface UpdateDeviceNameResponse {
  device: DeviceSummaryDto;
  serverTime: string;
}

export interface FamilyDto {
  id: string;
  childNickname: string | null;
  ageTier: AgeTier;
  membership: MembershipDto;
  mode: Mode;
  rules: RuleParams;
  epoch: number;
  createdAt: string;
  updatedAt: string;
  devices: DeviceSummaryDto[];
}

export interface MeResponse {
  parent: ParentDto;
  family: FamilyDto | null;
  serverTime: string;
}

export interface DevLoginRequest {
  devUserId: string;
  displayName?: string;
}

export interface WxLoginRequest {
  code: string;
}

export interface LoginResponse {
  token: string;
  tokenType: "Bearer";
  expiresAt: string;
  parent: ParentDto;
  family: FamilyDto | null;
}

export interface CreateFamilyRequest {
  childNickname?: string | null;
  ageTier: AgeTier;
}

export interface UpdateFamilyRequest {
  childNickname?: string | null;
  ageTier?: AgeTier;
}

export interface RuleDeviceEffectDto {
  deviceId: string;
  online: boolean;
  applied: "immediate" | "on-sync";
  pendingSync: boolean;
}

export interface RulesDto {
  mode: Mode;
  rules: RuleParams;
  storedRules: RuleParams;
  presets: Record<Mode, RuleParams>;
  editable: boolean;
  customRulesActive: boolean;
  validation: RuleValidationResult;
  epoch: number;
}

export interface UpdateRulesRequest {
  mode?: Mode;
  rules?: RuleParams;
}

export interface UpdateRulesResponse {
  rules: RulesDto;
  epoch: number;
  devices: RuleDeviceEffectDto[];
  serverTime: string;
}

export interface ManagedAppDto {
  packageName: string;
  displayName: string;
  source: "builtin" | "custom";
}

export interface ManagedAppsDto {
  builtin: ManagedAppDto[];
  custom: ManagedAppDto[];
  effective: ManagedAppDto[];
  editable: boolean;
}

export interface ResolveBindingRequest {
  pairCode?: string;
  qrPayload?: string;
}

export interface ResolvedBindingDto {
  ticketId: string;
  pairCode: string;
  deviceName: string;
  expiresAt: string;
  serverTime: string;
}

export interface ClaimBindingRequest {
  ticketId: string;
}

export interface ClaimBindingResponse {
  device: DeviceSummaryDto;
  family: FamilyDto;
  serverTime: string;
}

export interface UnbindDeviceResponse {
  ok: true;
  deviceId: string;
  unboundAt: string;
}

export interface CreateUnlockRequest {
  minutes: number;
}

export interface ExtendUnlockRequest {
  minutes: number;
}

export interface UnlockResponse {
  unlock: UnlockRecordDto;
  device: DeviceSummaryDto;
  serverTime: string;
}

export interface UnlockStateResponse {
  active: UnlockRecordDto | null;
  history: UnlockRecordDto[];
  serverTime: string;
}

export interface ReportQuizStatsDto {
  gateTriggers: number;
  completedGates: number;
  attempts: number;
  completionRate: number | null;
  firstTryCorrect: number;
  firstTryCorrectRate: number | null;
  correctAnswers: number;
  averageAttempts: number | null;
  rewardsGranted: number;
  rewardMinutes: number;
}

export interface ReportUnlockDto {
  unlockId: string;
  status: UnlockStatus;
  startedAt: string;
  endsAt: string;
  endedAt: string | null;
  minutes: number;
  endedEarly: boolean;
  initiatorParentId: string;
}

export interface ReportDeviceDto {
  deviceId: string;
  deviceName: string;
  day: string;
  online: boolean;
  guardedWatchSeconds: number;
  parentWatchSeconds: number;
  longestChildSessionSeconds: number;
  quiz: ReportQuizStatsDto;
  restCount: number;
  lockEvents: number;
  unlocks: ReportUnlockDto[];
}

export interface TodayReportTotalsDto {
  guardedWatchSeconds: number;
  parentWatchSeconds: number;
  quiz: ReportQuizStatsDto;
  restCount: number;
  lockEvents: number;
  unlockCount: number;
}

export interface TodayReportResponse {
  date: string;
  membership: MembershipDto;
  devices: ReportDeviceDto[];
  totals: TodayReportTotalsDto;
  serverTime: string;
}
