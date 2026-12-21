import type {
  AgeTier,
  LockReason,
  MembershipPlan,
  Mode,
  RuleParams,
  RuleValidationResult,
} from "./rules-params";

export type QuestionLevel = "normal" | "easy";
export type OptionStyle = "icons" | "numeric" | "text";

export type ApiErrorCode =
  | "BAD_REQUEST"
  | "VALIDATION_FAILED"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "GONE"
  | "MEMBERSHIP_REQUIRED"
  | "DEVICE_LIMIT_REACHED"
  | "FAMILY_REQUIRED"
  | "FAMILY_EXISTS"
  | "BINDING_CODE_INVALID"
  | "BINDING_TICKET_EXPIRED"
  | "BINDING_TICKET_ALREADY_CLAIMED"
  | "DEVICE_OFFLINE"
  | "DEVICE_UNBOUND"
  | "RULE_INVALID"
  | "UNLOCK_DURATION_INVALID"
  | "UNLOCK_NOT_ACTIVE"
  | "UNLOCK_ALREADY_ACTIVE"
  | "QUESTION_INVALID"
  | "QUIZ_QUESTION_NOT_FOUND"
  | "DAY_OUT_OF_RANGE"
  | "IDEMPOTENCY_CONFLICT"
  | "ADMIN_UNAUTHORIZED"
  | "RATE_LIMITED"
  | "WX_NOT_CONFIGURED"
  | "WX_CODE_INVALID"
  | "WX_UPSTREAM_ERROR"
  | "INTERNAL_ERROR"
  | "SERVICE_UNAVAILABLE";

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: Record<string, unknown>;
    requestId?: string;
  };
}

export interface HealthResponse {
  ok: boolean;
  db: boolean;
  serverTime: string;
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

export interface UpdateFamilyManagedAppsRequest {
  custom: Array<{ packageName: string; displayName: string }>;
}

export interface UpdateFamilyManagedAppsResponse {
  managedApps: ManagedAppsDto;
  epoch: number;
  devices: RuleDeviceEffectDto[];
  serverTime: string;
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

export interface DeviceDetailDto {
  device: DeviceSummaryDto;
  today: DeviceRuntimeSummaryDto | null;
  activeUnlock: UnlockRecordDto | null;
  unlockHistory: UnlockRecordDto[];
}

export interface FamilyDevicesResponse {
  devices: DeviceSummaryDto[];
  serverTime: string;
}

export interface DeviceConfigIdentityDto {
  id: string;
  name: string;
  guarded: boolean;
  suspendReason: "membership_expired" | null;
  boundAt: string;
  strictLockEnabled: boolean;
}

export interface DeviceBypassStateDto {
  revision: number;
  active: boolean;
  unlockId: string | null;
  startedAt: string | null;
  endsAt: string | null;
  remainingSeconds: number;
  grantedMinutes: number | null;
}

export interface DeviceConfigSnapshot {
  serverTime: string;
  epoch: number;
  device: DeviceConfigIdentityDto;
  family: {
    id: string;
    childNickname: string | null;
    ageTier: AgeTier;
    membership: MembershipDto;
  };
  mode: Mode;
  rules: RuleParams;
  customRulesActive: boolean;
  managedApps: ManagedAppDto[];
  bypass: DeviceBypassStateDto;
  forceLock: DeviceForceLockDto;
  today: DeviceRuntimeSummaryDto | null;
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

export interface CreateBindingTicketRequest {
  installationId: string;
  deviceName: string;
  model?: string;
  androidVersion?: string;
  appVersion?: string;
}

export interface BindingTicketDto {
  ticketId: string;
  pairCode: string;
  qrPayload: string;
  pollToken: string;
  expiresAt: string;
  ttlSeconds: number;
}

export interface BindingTicketPendingResponse {
  status: "pending";
  expiresAt: string;
  serverTime: string;
}

export interface BindingTicketBoundResponse {
  status: "bound";
  deviceId: string;
  deviceToken: string;
  familyId: string;
  boundAt: string;
  serverTime: string;
  config: DeviceConfigSnapshot;
}

export type BindingTicketStatusResponse = BindingTicketPendingResponse | BindingTicketBoundResponse;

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

export interface UsageDeltaDto {
  usageId: string;
  kind: "child" | "parent";
  seconds: number;
  sessionId?: string;
}

export interface QuizAnswerEventReward {
  gainMinutes: number;
  truncated: boolean;
  allowedMinutes: number;
  remainingSeconds: number;
  kAfter: number;
}

export interface QuizAnswerEventData {
  attemptId: string;
  gateId: string;
  questionId: string;
  optionIndex: number;
  correct: boolean;
  wrongStreakAfter: number;
  easyNext: boolean;
  reward: QuizAnswerEventReward | null;
}

export interface SyncGateOpenData {
  gateId: string;
}

export interface SyncGateSuspendedData {
  gateId: string | null;
}

export interface SyncRestStartData {
  minutesLabel: number;
  restMinutes: number;
}

export type SyncEmptyData = Record<string, never>;

export interface SyncLockData {
  reason: LockReason;
}

interface SyncEventBase {
  clientEventId: string;
  occurredAt: string;
}

export type SyncEventDto =
  | (SyncEventBase & { type: "gate_open"; data: SyncGateOpenData })
  | (SyncEventBase & { type: "gate_suspended"; data: SyncGateSuspendedData })
  | (SyncEventBase & { type: "rest_start"; data: SyncRestStartData })
  | (SyncEventBase & { type: "rest_end"; data: SyncEmptyData })
  | (SyncEventBase & { type: "lock"; data: SyncLockData })
  | (SyncEventBase & { type: "unlocked_by_rules"; data: SyncEmptyData })
  | (SyncEventBase & { type: "quiz_answer"; data: QuizAnswerEventData });

export type SyncEventType = SyncEventDto["type"];

export interface DeviceRuntimeStateInput {
  continuousSeconds: number;
  wrongStreak: number;
  gateOpen: boolean;
  gateSuspended: boolean;
  restActive: boolean;
  restEndsAt: string | null;
  locked: boolean;
  lockReason: LockReason | null;
}

export interface DeviceSyncRequest {
  day: string;
  utcOffsetMinutes: number;
  batchId: string;
  appliedEpoch: number;
  usage: UsageDeltaDto[];
  events: SyncEventDto[];
  state: DeviceRuntimeStateInput;
}

export interface DeviceSyncResponse {
  serverTime: string;
  day: string;
  accepted: {
    usageIds: string[];
    eventIds: string[];
  };
  duplicates: {
    usageIds: string[];
    eventIds: string[];
  };
  config: DeviceConfigSnapshot;
}

export interface QuizOptionPublicDto {
  label: string;
  icon?: string;
}

export type QuizVisualDto =
  | { type: "items"; icon: string; count: number }
  | { type: "groups"; icon: string; groups: number[] };

export interface QuizAudioDto {
  prompt?: string;
  explain?: string;
}

export interface QuizQuestionPublicDto {
  id: string;
  tier: AgeTier;
  level: QuestionLevel;
  prompt: string;
  optionStyle: OptionStyle;
  options: QuizOptionPublicDto[];
  visual?: QuizVisualDto;
  audio?: QuizAudioDto;
}

export interface QuizNextRequest {
  day: string;
  utcOffsetMinutes: number;
  level?: QuestionLevel;
  excludeQuestionIds?: string[];
}

export interface QuizNextResponse {
  question: QuizQuestionPublicDto;
  day: string;
  serverTime: string;
}

export interface QuizAnswerRequest {
  attemptId: string;
  questionId: string;
  optionIndex: number;
  day: string;
  utcOffsetMinutes: number;
  gateId: string;
}

export interface RewardResultDto {
  kBefore: number;
  kAfter: number;
  allowedBeforeSeconds: number;
  allowedAfterSeconds: number;
  gainMinutes: number;
  gainSeconds: number;
  truncated: boolean;
  hardCapMinutes: number;
  remainingSeconds: number;
}

export interface QuizAnswerResponse {
  attemptId: string;
  questionId: string;
  correct: boolean;
  correctIndex: number;
  explain: string;
  reward: RewardResultDto | null;
  day: string;
  serverTime: string;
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

export interface AdminSessionResponse {
  ok: true;
  serverTime: string;
}

export interface AdminFamilySummaryDto {
  id: string;
  childNickname: string | null;
  ageTier: AgeTier;
  membership: MembershipDto;
  epoch: number;
  createdAt: string;
  deviceCount: number;
  onlineDeviceCount: number;
  parentId: string;
  parentDisplayName: string;
}

export interface AdminFamilyListResponse {
  items: AdminFamilySummaryDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AdminFamilyDetailDto {
  family: FamilyDto;
  rules: RulesDto;
  managedApps: ManagedAppsDto;
  parent: ParentDto;
}

export interface AdminDeviceDto extends DeviceSummaryDto {
  familyId: string;
  familyChildNickname: string | null;
}

export interface AdminDeviceListResponse {
  items: AdminDeviceDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AdminUpdateMembershipRequest {
  plan: MembershipPlan;
  expiresAt?: string | null;
}

export interface AdminUpdateMembershipResponse {
  family: FamilyDto;
  serverTime: string;
}

export interface AdminManagedAppDto {
  id: string;
  packageName: string;
  displayName: string;
  enabled: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminManagedAppCreateRequest {
  packageName: string;
  displayName: string;
  enabled?: boolean;
  sortOrder?: number;
}

export interface AdminManagedAppUpdateRequest {
  packageName?: string;
  displayName?: string;
  enabled?: boolean;
  sortOrder?: number;
}

export interface AdminManagedAppListResponse {
  items: AdminManagedAppDto[];
}

export interface QuizOptionAdminDto {
  label: string;
  icon?: string;
  correct: boolean;
}

export interface QuizQuestionAdminDto {
  id: string;
  tier: AgeTier;
  level: QuestionLevel;
  prompt: string;
  optionStyle: OptionStyle;
  options: QuizOptionAdminDto[];
  explain: string;
  visual?: QuizVisualDto;
  audio?: QuizAudioDto;
}

export interface CreateQuestionRequest {
  id: string;
  tier: AgeTier;
  level: QuestionLevel;
  prompt: string;
  optionStyle: OptionStyle;
  options: QuizOptionAdminDto[];
  explain: string;
  visual?: QuizVisualDto;
  audio?: QuizAudioDto;
}

export type UpdateQuestionRequest = Omit<CreateQuestionRequest, "id">;

export interface AdminQuestionListResponse {
  items: QuizQuestionAdminDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AdminQuestionResponse {
  question: QuizQuestionAdminDto;
  serverTime: string;
}
