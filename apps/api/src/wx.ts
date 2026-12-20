import { ApiError, fail } from "./errors";

const WX_CODE2SESSION_URL = "https://api.weixin.qq.com/sns/jscode2session";
const WX_INVALID_CODE_CODES = new Set([40029, 40163, 40226]);

export interface WxSession {
  openid: string;
}

export interface WxGateway {
  codeToSession(code: string): Promise<WxSession>;
}

interface Code2SessionPayload {
  openid?: string;
  errcode?: number;
  errmsg?: string;
}

export function createWxGateway(env: NodeJS.ProcessEnv = process.env): WxGateway {
  const appId = env.WX_APPID ?? "";
  const appSecret = env.WX_APPSECRET ?? "";
  return {
    async codeToSession(code: string): Promise<WxSession> {
      if (appId.length === 0 || appSecret.length === 0) {
        fail(503, "WX_NOT_CONFIGURED", "微信登录暂未配置");
      }
      const url = new URL(WX_CODE2SESSION_URL);
      url.searchParams.set("appid", appId);
      url.searchParams.set("secret", appSecret);
      url.searchParams.set("js_code", code);
      url.searchParams.set("grant_type", "authorization_code");
      let payload: Code2SessionPayload;
      try {
        const response = await fetch(url, { headers: { Accept: "application/json" } });
        if (!response.ok) {
          fail(502, "WX_UPSTREAM_ERROR", "微信服务暂时不可用");
        }
        payload = (await response.json()) as Code2SessionPayload;
      } catch (error) {
        if (error instanceof ApiError) throw error;
        fail(502, "WX_UPSTREAM_ERROR", "微信服务暂时不可用");
      }
      const errcode = typeof payload.errcode === "number" ? payload.errcode : 0;
      if (errcode !== 0) {
        if (WX_INVALID_CODE_CODES.has(errcode)) {
          fail(401, "WX_CODE_INVALID", "微信登录凭证无效，请重试");
        }
        if (errcode === 45011) {
          fail(429, "RATE_LIMITED", "微信登录请求太频繁，请稍后再试");
        }
        fail(502, "WX_UPSTREAM_ERROR", "微信服务暂时不可用", {
          errcode,
          errmsg: payload.errmsg ?? "",
        });
      }
      if (typeof payload.openid !== "string" || payload.openid.length === 0) {
        fail(502, "WX_UPSTREAM_ERROR", "微信服务返回数据不完整");
      }
      return { openid: payload.openid };
    },
  };
}
