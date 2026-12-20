import type {
  AdminDeviceListResponse,
  AdminFamilyDetailDto,
  AdminFamilyListResponse,
  AdminManagedAppCreateRequest,
  AdminManagedAppDto,
  AdminManagedAppListResponse,
  AdminManagedAppUpdateRequest,
  AdminQuestionListResponse,
  AdminQuestionResponse,
  AdminSessionResponse,
  AdminUpdateMembershipRequest,
  AdminUpdateMembershipResponse,
  CreateQuestionRequest,
  UpdateQuestionRequest,
} from "@quiz-pause/shared";

const TOKEN_KEY = "quizpause_console_admin_token";
const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

let currentToken: string | null = sessionStorage.getItem(TOKEN_KEY);
let unauthorizedHandler: (() => void) | null = null;

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown> | undefined;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getToken(): string | null {
  return currentToken;
}

export function setToken(token: string | null): void {
  currentToken = token;
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function errorDetailsList(error: unknown): string[] {
  if (!(error instanceof ApiRequestError)) return [];
  const errors = error.details?.errors;
  if (!Array.isArray(errors)) return [];
  return errors.filter((item): item is string => typeof item === "string");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseErrorBody(
  value: unknown,
): { code: string; message: string; details?: Record<string, unknown> } | null {
  if (!isRecord(value) || !isRecord(value.error)) return null;
  const error = value.error;
  if (typeof error.code !== "string" || typeof error.message !== "string") return null;
  return {
    code: error.code,
    message: error.message,
    ...(isRecord(error.details) ? { details: error.details } : {}),
  };
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null } = {},
): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const token = options.token === undefined ? currentToken : options.token;
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json; charset=utf-8";
  if (method !== "GET" && method !== "HEAD") headers["Idempotency-Key"] = crypto.randomUUID();

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch {
    throw new ApiRequestError(0, "NETWORK_ERROR", "无法连接 API，请检查服务地址或网络。");
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const parsedError = parseErrorBody(parsed);
    if (response.status === 401) {
      setToken(null);
      unauthorizedHandler?.();
    }
    throw new ApiRequestError(
      response.status,
      parsedError?.code ?? "HTTP_ERROR",
      parsedError?.message ?? `请求失败（HTTP ${response.status}）`,
      parsedError?.details,
    );
  }

  return parsed as T;
}

function queryString(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text.length > 0 ? `?${text}` : "";
}

export const adminApi = {
  session: () => request<AdminSessionResponse>("/api/admin/session"),
  listQuestions: (params: { tier?: string; level?: string; page?: number; pageSize?: number }) =>
    request<AdminQuestionListResponse>(`/api/admin/questions${queryString(params)}`),
  getQuestion: (id: string) =>
    request<AdminQuestionResponse>(`/api/admin/questions/${encodeURIComponent(id)}`),
  createQuestion: (body: CreateQuestionRequest) =>
    request<AdminQuestionResponse>("/api/admin/questions", { method: "POST", body }),
  updateQuestion: (id: string, body: UpdateQuestionRequest) =>
    request<AdminQuestionResponse>(`/api/admin/questions/${encodeURIComponent(id)}`, {
      method: "PUT",
      body,
    }),
  deleteQuestion: (id: string) =>
    request<void>(`/api/admin/questions/${encodeURIComponent(id)}`, { method: "DELETE" }),
  listFamilies: (params: { query?: string; page?: number; pageSize?: number }) =>
    request<AdminFamilyListResponse>(`/api/admin/families${queryString(params)}`),
  getFamily: (familyId: string) =>
    request<AdminFamilyDetailDto>(`/api/admin/families/${encodeURIComponent(familyId)}`),
  updateMembership: (familyId: string, body: AdminUpdateMembershipRequest) =>
    request<AdminUpdateMembershipResponse>(
      `/api/admin/families/${encodeURIComponent(familyId)}/membership`,
      { method: "PATCH", body },
    ),
  listDevices: (params: { familyId?: string; online?: string; page?: number; pageSize?: number }) =>
    request<AdminDeviceListResponse>(`/api/admin/devices${queryString(params)}`),
  listManagedApps: () => request<AdminManagedAppListResponse>("/api/admin/managed-apps"),
  createManagedApp: (body: AdminManagedAppCreateRequest) =>
    request<AdminManagedAppDto>("/api/admin/managed-apps", { method: "POST", body }),
  updateManagedApp: (appId: string, body: AdminManagedAppUpdateRequest) =>
    request<AdminManagedAppDto>(`/api/admin/managed-apps/${encodeURIComponent(appId)}`, {
      method: "PATCH",
      body,
    }),
  deleteManagedApp: (appId: string) =>
    request<void>(`/api/admin/managed-apps/${encodeURIComponent(appId)}`, { method: "DELETE" }),
};
