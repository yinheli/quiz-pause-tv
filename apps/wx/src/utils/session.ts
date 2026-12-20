import type { DevLoginResponse, FamilyDto, ParentDto, RuleDeviceEffectDto } from "../core/types";

export interface SessionState {
  token: string;
  tokenType: "Bearer";
  expiresAt: string;
  parent: ParentDto;
  family: FamilyDto | null;
}

export interface FamilyDraft {
  nickname: string;
  ageTier: string;
}

interface PendingSyncRecord {
  familyId: string;
  epoch: number;
}

const SESSION_KEY = "qp_session";
const DEV_USER_KEY = "qp_dev_user_id";
const API_BASE_KEY = "qp_api_base";
const DRAFT_KEY = "qp_create_family_draft";
const PENDING_SYNC_KEY = "qp_pending_sync";
const DEFAULT_API_BASE = "http://localhost:8787";

let sessionCache: SessionState | null | undefined;
let flashMessage = "";

function safeGet<T>(key: string): T | null {
  try {
    const value = wx.getStorageSync(key);
    if (value === "" || value === undefined || value === null) return null;
    return value as T;
  } catch {
    return null;
  }
}

function safeSet(key: string, value: unknown): void {
  try {
    wx.setStorageSync(key, value);
  } catch {
    return;
  }
}

function safeRemove(key: string): void {
  try {
    wx.removeStorageSync(key);
  } catch {
    return;
  }
}

export function getSession(): SessionState | null {
  if (sessionCache !== undefined) return sessionCache;
  const stored = safeGet<SessionState>(SESSION_KEY);
  if (
    stored &&
    typeof stored.token === "string" &&
    stored.token.length > 0 &&
    stored.parent &&
    typeof stored.parent.id === "string"
  ) {
    sessionCache = {
      token: stored.token,
      tokenType: "Bearer",
      expiresAt: typeof stored.expiresAt === "string" ? stored.expiresAt : "",
      parent: stored.parent,
      family: stored.family ?? null,
    };
  } else {
    sessionCache = null;
  }
  return sessionCache;
}

export function saveSession(session: SessionState): void {
  sessionCache = session;
  safeSet(SESSION_KEY, session);
}

export function saveLogin(response: DevLoginResponse): SessionState {
  const session: SessionState = {
    token: response.token,
    tokenType: "Bearer",
    expiresAt: response.expiresAt,
    parent: response.parent,
    family: response.family,
  };
  saveSession(session);
  return session;
}

export function updateSessionProfile(parent: ParentDto, family: FamilyDto | null): void {
  const session = getSession();
  if (!session) return;
  saveSession({ ...session, parent, family });
}

export function saveFamily(family: FamilyDto | null): void {
  const session = getSession();
  if (!session) return;
  saveSession({ ...session, family });
}

export function clearSession(): void {
  sessionCache = null;
  safeRemove(SESSION_KEY);
  safeRemove(PENDING_SYNC_KEY);
  flashMessage = "";
}

export function isLoggedIn(): boolean {
  const session = getSession();
  if (!session) return false;
  if (session.expiresAt) {
    const expiresMs = Date.parse(session.expiresAt);
    if (Number.isFinite(expiresMs) && expiresMs <= Date.now()) {
      clearSession();
      return false;
    }
  }
  return true;
}

export function getDevUserId(): string {
  const stored = safeGet<string>(DEV_USER_KEY);
  if (typeof stored === "string" && stored.trim().length > 0) return stored.trim();
  const created = `dev-parent-${Math.floor(Math.random() * 0xffffff)
    .toString(16)
    .padStart(6, "0")}`;
  safeSet(DEV_USER_KEY, created);
  return created;
}

export function setDevUserId(value: string): void {
  const trimmed = value.trim();
  if (trimmed.length > 0) safeSet(DEV_USER_KEY, trimmed);
}

export function getApiBase(): string {
  const stored = safeGet<string>(API_BASE_KEY);
  const raw =
    typeof stored === "string" && stored.trim().length > 0 ? stored.trim() : DEFAULT_API_BASE;
  return raw.replace(/\/+$/, "");
}

export function setApiBase(value: string): void {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (trimmed.length > 0) safeSet(API_BASE_KEY, trimmed);
}

export function loadFamilyDraft(): FamilyDraft {
  const draft = safeGet<Partial<FamilyDraft>>(DRAFT_KEY);
  return {
    nickname: typeof draft?.nickname === "string" ? draft.nickname : "",
    ageTier: typeof draft?.ageTier === "string" ? draft.ageTier : "",
  };
}

export function saveFamilyDraft(draft: FamilyDraft): void {
  safeSet(DRAFT_KEY, draft);
}

export function clearFamilyDraft(): void {
  safeRemove(DRAFT_KEY);
}

export function rememberPendingSync(
  familyId: string,
  epoch: number,
  effects: RuleDeviceEffectDto[],
): void {
  if (effects.some((effect) => effect.pendingSync)) {
    const record: PendingSyncRecord = { familyId, epoch };
    safeSet(PENDING_SYNC_KEY, record);
  } else {
    safeRemove(PENDING_SYNC_KEY);
  }
}

export function pendingSyncForFamily(family: FamilyDto): boolean {
  const stored = safeGet<Partial<PendingSyncRecord>>(PENDING_SYNC_KEY);
  if (!stored || stored.familyId !== family.id) return false;
  const storedEpoch = stored.epoch;
  if (typeof storedEpoch !== "number" || storedEpoch !== family.epoch) return false;
  if (family.devices.length === 0) return false;
  return family.devices.some((device) => {
    if (!device.online) return true;
    return device.appliedEpoch !== null && device.appliedEpoch < storedEpoch;
  });
}

export function clearPendingSync(): void {
  safeRemove(PENDING_SYNC_KEY);
}

export function setFlash(message: string): void {
  flashMessage = message;
}

export function takeFlash(): string {
  const message = flashMessage;
  flashMessage = "";
  return message;
}
