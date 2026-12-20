import type { AdminFamilyListResponse } from "@quiz-pause/shared";
import { type FormEvent, useEffect, useState } from "react";
import { adminApi } from "../api";
import { AppLink } from "../components/AppLink";
import {
  Badge,
  EmptyState,
  ErrorBanner,
  formatDateTime,
  Loading,
  Pagination,
} from "../components/ui";
import { buildPath, navigate, useLocation } from "../router";

const PAGE_SIZE = 20;

function membershipBadge(membership: {
  plan: "free" | "member";
  active: boolean;
  expiresAt: string | null;
}) {
  if (membership.plan === "member" && membership.active) {
    return (
      <div className="space-y-1">
        <Badge tone="leaf">会员</Badge>
        <div className="text-xs text-muted">
          {membership.expiresAt ? `至 ${formatDateTime(membership.expiresAt)}` : "永久"}
        </div>
      </div>
    );
  }
  if (membership.plan === "member") {
    return (
      <div className="space-y-1">
        <Badge tone="danger">会员已失效</Badge>
        <div className="text-xs text-muted">
          {membership.expiresAt ? `到期 ${formatDateTime(membership.expiresAt)}` : "未生效"}
        </div>
      </div>
    );
  }
  return <Badge>免费</Badge>;
}

export function FamiliesPage() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const query = params.get("query") ?? "";
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);

  const [queryInput, setQueryInput] = useState(query);
  const [data, setData] = useState<AdminFamilyListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setQueryInput(query);
  }, [query]);

  useEffect(() => {
    const currentReload = reloadKey;
    let cancelled = false;
    setLoading(true);
    setError(null);
    adminApi
      .listFamilies({ query: query || undefined, page, pageSize: PAGE_SIZE })
      .then((result) => {
        if (!cancelled && currentReload === reloadKey) setData(result);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query, page, reloadKey]);

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate(buildPath("/families", { query: queryInput.trim(), page: 1 }));
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-ink">家庭</h1>
        <p className="mt-1 text-sm text-muted">
          只读查看家庭、规则与会员状态；进入详情可手工切换会员标记（用于测试开通与到期）。
        </p>
      </div>

      <ErrorBanner error={error} onRetry={() => setReloadKey((value) => value + 1)} />

      <form onSubmit={handleSearch} className="card flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-56 flex-1">
          <label className="field-label" htmlFor="family-query">
            搜索孩子昵称 / 家长显示名 / 家庭 ID
          </label>
          <input
            id="family-query"
            className="field-input"
            value={queryInput}
            onChange={(event) => setQueryInput(event.target.value)}
            placeholder="输入关键词"
          />
        </div>
        <button type="submit" className="btn btn-primary">
          搜索
        </button>
        {query ? (
          <button type="button" className="btn btn-secondary" onClick={() => navigate("/families")}>
            清除
          </button>
        ) : null}
      </form>

      {loading && !data ? (
        <Loading />
      ) : data && data.items.length === 0 ? (
        <EmptyState>没有找到家庭。</EmptyState>
      ) : data ? (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>家庭 ID</th>
                  <th>孩子</th>
                  <th>年龄档</th>
                  <th>会员</th>
                  <th>设备</th>
                  <th>epoch</th>
                  <th>家长</th>
                  <th>创建时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((family) => (
                  <tr key={family.id}>
                    <td className="whitespace-nowrap font-mono text-xs">{family.id}</td>
                    <td className="whitespace-nowrap">{family.childNickname || "（未填写）"}</td>
                    <td className="whitespace-nowrap">{family.ageTier}</td>
                    <td>{membershipBadge(family.membership)}</td>
                    <td className="whitespace-nowrap">
                      {family.deviceCount} 台（在线 {family.onlineDeviceCount}）
                    </td>
                    <td className="whitespace-nowrap font-mono text-xs">{family.epoch}</td>
                    <td className="whitespace-nowrap">
                      <div>{family.parentDisplayName}</div>
                      <div className="font-mono text-xs text-muted">{family.parentId}</div>
                    </td>
                    <td className="whitespace-nowrap text-xs text-muted">
                      {formatDateTime(family.createdAt)}
                    </td>
                    <td className="whitespace-nowrap">
                      <AppLink
                        to={`/families/${encodeURIComponent(family.id)}`}
                        className="btn-link text-sm"
                      >
                        查看
                      </AppLink>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            onChange={(nextPage) =>
              navigate(buildPath("/families", { query: query || undefined, page: nextPage }))
            }
          />
        </>
      ) : null}
    </div>
  );
}
