import type {
  ClaimBindingResponse,
  CreateFamilyRequest,
  CreateUnlockRequest,
  LoginResponse,
  DeviceLockResponse,
  ExtendUnlockRequest,
  FamilyDto,
  ManagedAppsDto,
  MeResponse,
  ResolveBindingRequest,
  ResolvedBindingDto,
  RulesDto,
  TodayReportResponse,
  UnbindDeviceResponse,
  UnlockResponse,
  UnlockStateResponse,
  UpdateDeviceNameRequest,
  UpdateDeviceNameResponse,
  UpdateFamilyRequest,
  UpdateRulesRequest,
  UpdateStrictLockRequest,
  UpdateRulesResponse,
} from "../core/types";
import { request } from "./request";

export const api = {
  devLogin(devUserId: string, displayName?: string): Promise<LoginResponse> {
    const body: { devUserId: string; displayName?: string } = { devUserId };
    if (displayName && displayName.trim().length > 0) body.displayName = displayName.trim();
    return request<LoginResponse>("/api/auth/dev-login", {
      method: "POST",
      auth: false,
      body,
      skipIdempotency: true,
    });
  },

  wxLogin(code: string): Promise<LoginResponse> {
    return request<LoginResponse>("/api/auth/wx-login", {
      method: "POST",
      auth: false,
      body: { code },
      skipIdempotency: true,
    });
  },

  logout(): Promise<void> {
    return request<void>("/api/auth/logout", {
      method: "POST",
      body: {},
    });
  },

  me(): Promise<MeResponse> {
    return request<MeResponse>("/api/me");
  },

  createFamily(body: CreateFamilyRequest): Promise<FamilyDto> {
    return request<FamilyDto>("/api/family", { method: "POST", body });
  },

  updateFamily(body: UpdateFamilyRequest): Promise<FamilyDto> {
    return request<FamilyDto>("/api/family", { method: "PUT", body });
  },

  getRules(): Promise<RulesDto> {
    return request<RulesDto>("/api/family/rules");
  },

  updateRules(body: UpdateRulesRequest): Promise<UpdateRulesResponse> {
    return request<UpdateRulesResponse>("/api/family/rules", { method: "PUT", body });
  },

  getManagedApps(): Promise<ManagedAppsDto> {
    return request<ManagedAppsDto>("/api/family/managed-apps");
  },

  resolveBinding(body: ResolveBindingRequest): Promise<ResolvedBindingDto> {
    return request<ResolvedBindingDto>("/api/binding/resolve", { method: "POST", body });
  },

  claimBinding(ticketId: string): Promise<ClaimBindingResponse> {
    return request<ClaimBindingResponse>("/api/binding/claim", {
      method: "POST",
      body: { ticketId },
    });
  },

  getUnlocks(deviceId: string): Promise<UnlockStateResponse> {
    return request<UnlockStateResponse>(
      `/api/family/devices/${encodeURIComponent(deviceId)}/unlocks`,
    );
  },

  createUnlock(deviceId: string, body: CreateUnlockRequest): Promise<UnlockResponse> {
    return request<UnlockResponse>(`/api/family/devices/${encodeURIComponent(deviceId)}/unlocks`, {
      method: "POST",
      body,
    });
  },

  extendUnlock(
    deviceId: string,
    unlockId: string,
    body: ExtendUnlockRequest,
  ): Promise<UnlockResponse> {
    return request<UnlockResponse>(
      `/api/family/devices/${encodeURIComponent(deviceId)}/unlocks/${encodeURIComponent(unlockId)}/extend`,
      { method: "POST", body },
    );
  },

  endUnlock(deviceId: string, unlockId: string): Promise<UnlockResponse> {
    return request<UnlockResponse>(
      `/api/family/devices/${encodeURIComponent(deviceId)}/unlocks/${encodeURIComponent(unlockId)}/end`,
      { method: "POST", body: {} },
    );
  },

  setStrictLock(deviceId: string, body: UpdateStrictLockRequest): Promise<DeviceLockResponse> {
    return request<DeviceLockResponse>(
      `/api/family/devices/${encodeURIComponent(deviceId)}/strict-lock`,
      { method: "PUT", body },
    );
  },

  renameDevice(deviceId: string, body: UpdateDeviceNameRequest): Promise<UpdateDeviceNameResponse> {
    return request<UpdateDeviceNameResponse>(
      `/api/family/devices/${encodeURIComponent(deviceId)}/name`,
      { method: "PUT", body },
    );
  },

  forceLock(deviceId: string): Promise<DeviceLockResponse> {
    return request<DeviceLockResponse>(
      `/api/family/devices/${encodeURIComponent(deviceId)}/force-lock`,
      { method: "POST", body: {} },
    );
  },

  releaseForceLock(deviceId: string): Promise<DeviceLockResponse> {
    return request<DeviceLockResponse>(
      `/api/family/devices/${encodeURIComponent(deviceId)}/force-lock`,
      { method: "DELETE", body: {} },
    );
  },

  getTodayReport(): Promise<TodayReportResponse> {
    return request<TodayReportResponse>("/api/family/report/today");
  },

  deleteDevice(deviceId: string): Promise<UnbindDeviceResponse> {
    return request<UnbindDeviceResponse>(`/api/family/devices/${encodeURIComponent(deviceId)}`, {
      method: "DELETE",
    });
  },
};
