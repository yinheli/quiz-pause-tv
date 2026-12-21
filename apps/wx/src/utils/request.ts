import { ApiError, parseApiError } from "../core/errors";
import { createIdempotencyKey } from "../core/ids";
import { clearSession, getApiBase, getSession, saveFamily } from "./session";

// `PATCH` stays in the type because the API contract keeps it as an alias, but WeChat's
// `wx.request` whitelist omits PATCH; every call from this app must use GET/POST/PUT/DELETE.
type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  auth?: boolean;
  skipIdempotency?: boolean;
}

let clockSkewMs = 0;

export function serverNowMs(): number {
  return Date.now() + clockSkewMs;
}

export function resetClockSkew(): void {
  clockSkewMs = 0;
}

function recordServerTime(value: unknown): void {
  if (typeof value !== "string" || value.length === 0) return;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return;
  clockSkewMs = parsed - Date.now();
}

function headerValue(header: Record<string, string> | undefined, name: string): string | null {
  if (!header) return null;
  const target = name.toLowerCase();
  for (const key of Object.keys(header)) {
    if (key.toLowerCase() === target) return header[key] ?? null;
  }
  return null;
}

const WRITE_METHODS: ReadonlyArray<HttpMethod> = ["POST", "PUT", "PATCH", "DELETE"];

export function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? "GET";
  const auth = options.auth !== false;
  const session = auth ? getSession() : null;
  const header: Record<string, string> = {
    Accept: "application/json",
  };
  if (options.body !== undefined) header["Content-Type"] = "application/json; charset=utf-8";
  if (session?.token) header.Authorization = `Bearer ${session.token}`;
  if (
    WRITE_METHODS.includes(method) &&
    !options.skipIdempotency &&
    path !== "/api/auth/dev-login" &&
    path !== "/api/auth/wx-login"
  ) {
    header["Idempotency-Key"] = createIdempotencyKey();
  }

  return new Promise<T>((resolve, reject) => {
    wx.request({
      url: `${getApiBase()}${path}`,
      method: method as WechatMiniprogram.RequestOption["method"],
      data: options.body as WechatMiniprogram.RequestOption["data"],
      header,
      success: (response) => {
        const bodyText = typeof response.data === "string" ? response.data : "";
        const headerTime = headerValue(response.header, "X-Server-Time");
        if (headerTime) recordServerTime(headerTime);
        const payload =
          bodyText.length > 0
            ? (() => {
                try {
                  return JSON.parse(bodyText);
                } catch {
                  return response.data;
                }
              })()
            : response.data;
        if (typeof payload === "object" && payload !== null && "serverTime" in payload) {
          recordServerTime((payload as { serverTime?: unknown }).serverTime);
        }

        const status = response.statusCode;
        if (status >= 200 && status < 300) {
          if (status === 204) {
            resolve(undefined as T);
            return;
          }
          resolve(payload as T);
          return;
        }

        const parsed = parseApiError(status, payload);
        const error = new ApiError(
          status,
          parsed.code,
          parsed.message,
          parsed.details,
          parsed.requestId,
        );
        if (status === 401 && auth) {
          clearSession();
          resetClockSkew();
          error.redirected = true;
          wx.reLaunch({ url: "/pages/welcome/index" });
        } else if (parsed.code === "FAMILY_REQUIRED") {
          saveFamily(null);
          error.redirected = true;
          wx.reLaunch({ url: "/pages/create-family/index" });
        }
        reject(error);
      },
      fail: (result) => {
        console.warn(`[request] ${method} ${path} fail: ${result.errMsg}`);
        reject(new ApiError(0, "NETWORK_ERROR", "网络连接失败，请检查网络后重试。"));
      },
    });
  });
}
