import type { ApiErrorCode } from "@quiz-pause/shared";

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details?: Record<string, unknown>;
  readonly extra?: Record<string, unknown>;

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    details?: Record<string, unknown>,
    extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.extra = extra;
  }
}

export function fail(
  status: number,
  code: ApiErrorCode,
  message: string,
  details?: Record<string, unknown>,
  extra?: Record<string, unknown>,
): never {
  throw new ApiError(status, code, message, details, extra);
}

export function validationFailed(message: string, errors: string[]): never {
  return fail(422, "VALIDATION_FAILED", message, { errors });
}
