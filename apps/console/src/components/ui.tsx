import type { ReactNode } from "react";
import { ApiRequestError, errorDetailsList } from "../api";

export function ErrorBanner({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  const message =
    error instanceof ApiRequestError
      ? error.message
      : error instanceof Error
        ? error.message
        : String(error);
  const details = errorDetailsList(error);
  const code = error instanceof ApiRequestError ? error.code : null;
  return (
    <div
      role="alert"
      className="rounded-lg border border-[#e3b7ac] bg-danger-soft px-4 py-3 text-sm text-danger"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-semibold">
          {message}
          {code ? (
            <span className="ml-2 font-mono text-xs font-normal opacity-80">{code}</span>
          ) : null}
        </p>
        {onRetry ? (
          <button type="button" className="btn-link text-sm" onClick={onRetry}>
            重试
          </button>
        ) : null}
      </div>
      {details.length > 0 ? (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed">
          {details.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-[#cfe3d4] bg-leaf-soft px-4 py-3 text-sm text-leaf">
      {children}
    </div>
  );
}

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "leaf" | "accent" | "danger";
  children: ReactNode;
}) {
  const cls = {
    neutral: "badge-neutral",
    leaf: "badge-leaf",
    accent: "badge-accent",
    danger: "badge-danger",
  }[tone];
  return <span className={`badge ${cls}`}>{children}</span>;
}

export function Loading({ label = "加载中…" }: { label?: string }) {
  return <p className="py-8 text-center text-sm text-muted">{label}</p>;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line-strong px-4 py-10 text-center text-sm text-muted">
      {children}
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
      <span>
        共 {total} 条 · 第 {page} / {totalPages} 页
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
        >
          上一页
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={page >= totalPages}
          onClick={() => onChange(page + 1)}
        >
          下一页
        </button>
      </div>
    </div>
  );
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function formatMinutes(seconds: number | undefined | null): string {
  if (seconds === undefined || seconds === null) return "—";
  return `${Math.floor(seconds / 60)} 分钟`;
}

export function formatDuration(seconds: number | undefined | null): string {
  if (seconds === undefined || seconds === null) return "—";
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes} 分 ${rest} 秒`;
}
