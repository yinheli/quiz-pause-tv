import type { ApiErrorBody, ApiErrorCode } from "./types";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  readonly requestId?: string;
  redirected = false;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
    requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export interface ErrorLike {
  status?: number;
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
  network?: boolean;
}

export function extractErrorMessages(details?: Record<string, unknown>): string[] {
  if (!details) return [];
  const raw = details.errors;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === "string" && item.length > 0);
}

export function parseApiError(
  status: number,
  body: unknown,
): { code: string; message: string; details?: Record<string, unknown>; requestId?: string } {
  const fallback = new ApiError(status, "INTERNAL_ERROR", "操作没有成功，请稍后再试。");
  if (typeof body === "string") {
    try {
      return parseApiError(status, JSON.parse(body));
    } catch {
      return { code: fallback.code, message: fallback.message };
    }
  }
  if (typeof body === "object" && body !== null) {
    const error = (body as Partial<ApiErrorBody>).error;
    if (error && typeof error === "object" && typeof error.code === "string") {
      return {
        code: error.code,
        message: typeof error.message === "string" ? error.message : fallback.message,
        details:
          typeof error.details === "object" && error.details !== null ? error.details : undefined,
        requestId: typeof error.requestId === "string" ? error.requestId : undefined,
      };
    }
  }
  return { code: fallback.code, message: fallback.message };
}

export function mapApiError(input: ErrorLike): string {
  if (input.network || input.code === "NETWORK_ERROR") {
    return "网络连接失败，请检查网络后重试。";
  }
  const details = input.details;
  const serverMessage = input.message?.trim();
  const detailErrors = extractErrorMessages(details);
  const code = input.code;

  switch (code) {
    case "UNAUTHORIZED":
      return "登录已过期，请重新登录。";
    case "WX_CODE_INVALID":
      return "微信登录失败，请重试。";
    case "WX_UPSTREAM_ERROR":
      return "微信服务暂时不可用，请稍后再试。";
    case "WX_NOT_CONFIGURED":
      return "微信登录暂未开放，请稍后再试。";
    case "FAMILY_REQUIRED":
      return "请先创建家庭。";
    case "FAMILY_EXISTS":
      return "这个账号已经有家庭了。";
    case "MEMBERSHIP_REQUIRED": {
      const feature = typeof details?.feature === "string" ? details.feature : "";
      if (feature === "report") return "今日报告是会员功能，会员有效后可查看。";
      if (feature === "custom-rules") return "免费版仅支持两套预设规则，开通会员后可自定义。";
      if (feature === "custom-apps") return "开通会员后可自定义受管视频应用。";
      return "这是会员功能，当前账号暂未开通会员。";
    }
    case "DEVICE_LIMIT_REACHED":
      return "绑定数量已达上限，暂时不能绑定更多电视。";
    case "DEVICE_OFFLINE":
      return "电视当前离线，现在不能远程解除。";
    case "BINDING_CODE_INVALID":
      return "没有找到这个配对码或二维码，请核对电视上显示的绑定码。";
    case "BINDING_TICKET_EXPIRED":
      return "绑定码已过期，请在电视上刷新二维码或配对码后再试。";
    case "BINDING_TICKET_ALREADY_CLAIMED":
      return "这个绑定码已经被认领，请在电视上刷新后重试。";
    case "UNLOCK_ALREADY_ACTIVE":
      return "电视已有生效中的临时解除，请直接延长时间。";
    case "UNLOCK_NOT_ACTIVE":
      return "这次临时解除已经结束，请重新创建。";
    case "UNLOCK_DURATION_INVALID":
      return detailErrors.length > 0
        ? detailErrors.join("；")
        : "临时解除时长无效：免费版可选 15 / 30 / 60 分钟，会员 15–180 分钟（5 分钟步进）。";
    case "RULE_INVALID":
      return detailErrors.length > 0
        ? detailErrors.join("；")
        : "规则数值不符合要求，请按提示调整后再保存。";
    case "VALIDATION_FAILED":
      return detailErrors.length > 0
        ? detailErrors.join("；")
        : serverMessage || "输入内容不符合要求，请检查后重试。";
    case "DAY_OUT_OF_RANGE":
      return "设备日期与服务器不一致，请稍后重试。";
    case "IDEMPOTENCY_CONFLICT":
      return "这次请求与之前的请求不一致，请重试。";
    case "RATE_LIMITED":
      return "操作太频繁了，请稍后再试。";
    case "NOT_FOUND":
      return serverMessage || "没有找到对应内容。";
    case "BAD_REQUEST":
      return serverMessage || "请求内容不正确，请检查后重试。";
    case "INTERNAL_ERROR":
    case "SERVICE_UNAVAILABLE":
      return "服务暂时不可用，请稍后再试。";
    default:
      return serverMessage || "操作没有成功，请稍后再试。";
  }
}

export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.redirected) return "";
    return mapApiError({
      status: error.status,
      code: error.code,
      message: error.message,
      details: error.details,
    });
  }
  if (error instanceof Error) return error.message || "操作没有成功，请稍后再试。";
  return "操作没有成功，请稍后再试。";
}

export function apiErrorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : "";
}

export type { ApiErrorCode };
