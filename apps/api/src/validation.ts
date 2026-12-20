import { fail, validationFailed } from "./errors";
import { dayDifference, dayKeyFromMs, isValidDayString } from "./time";
import { isNonEmptyString, isRecord } from "./util";

export interface ValidatedDay {
  day: string;
  utcOffsetMinutes: number;
  expectedDay: string;
}

export function validateDayAndOffset(body: Record<string, unknown>, now: Date): ValidatedDay {
  const errors: string[] = [];
  const day = body.day;
  const utcOffsetMinutes = body.utcOffsetMinutes;
  if (!isValidDayString(day)) errors.push("day 必须是 YYYY-MM-DD 格式的有效日期");
  if (
    typeof utcOffsetMinutes !== "number" ||
    !Number.isInteger(utcOffsetMinutes) ||
    utcOffsetMinutes < -840 ||
    utcOffsetMinutes > 840
  ) {
    errors.push("utcOffsetMinutes 必须是有效的整数分钟偏移");
  }
  if (errors.length > 0) validationFailed("请求参数校验失败", errors);
  const expectedDay = dayKeyFromMs(now.getTime(), utcOffsetMinutes as number);
  const dayValue = day as string;
  const difference = dayDifference(dayValue, expectedDay);
  if (difference < -7 || difference > 1) {
    const serverTime = now.toISOString();
    fail(
      409,
      "DAY_OUT_OF_RANGE",
      "日期超出服务器允许范围，请先校时",
      { day: dayValue, expectedDay, serverTime },
      { serverTime },
    );
  }
  return {
    day: dayValue,
    utcOffsetMinutes: utcOffsetMinutes as number,
    expectedDay,
  };
}

export function requireStringField(
  body: Record<string, unknown>,
  field: string,
  errors: string[],
  options: { maxLength?: number } = {},
): string {
  const value = body[field];
  if (!isNonEmptyString(value)) {
    errors.push(`${field} 必须是非空字符串`);
    return "";
  }
  const trimmed = value.trim();
  if (options.maxLength && trimmed.length > options.maxLength) {
    errors.push(`${field} 不能超过 ${options.maxLength} 个字符`);
  }
  return trimmed;
}

export function optionalStringField(
  body: Record<string, unknown>,
  field: string,
  errors: string[],
): string | null {
  const value = body[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    errors.push(`${field} 必须是字符串`);
    return null;
  }
  return value;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return isRecord(value);
}
