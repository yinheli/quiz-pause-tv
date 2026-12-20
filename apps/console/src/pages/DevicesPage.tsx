import type { AdminDeviceListResponse } from "@quiz-pause/shared";
import { type FormEvent, useEffect, useState } from "react";
import { adminApi } from "../api";
import { AppLink } from "../components/AppLink";
import {
  Badge,
  EmptyState,
  ErrorBanner,
  formatDateTime,
  formatMinutes,
  Loading,
  Pagination,
} from "../components/ui";
import { buildPath, navigate, useLocation } from "../router";

const PAGE_SIZE = 20;

export function DevicesPage() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const familyId = params.get("familyId") ?? "";
  const online = params.get("online") ?? "";
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);

  const [familyInput, setFamilyInput] = useState(familyId);
  const [onlineInput, setOnlineInput] = useState(online);
  const [data, setData] = useState<AdminDeviceListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setFamilyInput(familyId);
    setOnlineInput(online);
  }, [familyId, online]);

  useEffect(() => {
    const currentReload = reloadKey;
    let cancelled = false;
    setLoading(true);
    setError(null);
    adminApi
      .listDevices({
        familyId: familyId || undefined,
        online: online || undefined,
        page,
        pageSize: PAGE_SIZE,
      })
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
  }, [familyId, online, page, reloadKey]);

  function handleFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate(
      buildPath("/devices", {
        familyId: familyInput.trim(),
        online: onlineInput,
        page: 1,
      }),
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-ink">设备</h1>
        <p className="mt-1 text-sm text-muted">
          只读查看已绑定电视的在线状态、最后在线时间、受管状态与今日摘要。
        </p>
      </div>

      <ErrorBanner error={error} onRetry={() => setReloadKey((value) => value + 1)} />

      <form onSubmit={handleFilter} className="card flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-56 flex-1">
          <label className="field-label" htmlFor="device-family-filter">
            家庭 ID（familyId）
          </label>
          <input
            id="device-family-filter"
            className="field-input font-mono"
            value={familyInput}
            onChange={(event) => setFamilyInput(event.target.value)}
            placeholder="fam_..."
          />
        </div>
        <div className="w-full sm:w-40">
          <label className="field-label" htmlFor="device-online-filter">
            在线状态
          </label>
          <select
            id="device-online-filter"
            className="field-input"
            value={onlineInput}
            onChange={(event) => setOnlineInput(event.target.value)}
          >
            <option value="">全部</option>
            <option value="true">在线</option>
            <option value="false">离线</option>
          </select>
        </div>
        <button type="submit" className="btn btn-primary">
          筛选
        </button>
        {familyId || online ? (
          <button type="button" className="btn btn-secondary" onClick={() => navigate("/devices")}>
            清除
          </button>
        ) : null}
      </form>

      {loading && !data ? (
        <Loading />
      ) : data && data.items.length === 0 ? (
        <EmptyState>没有符合条件的设备。</EmptyState>
      ) : data ? (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>设备</th>
                  <th>家庭</th>
                  <th>在线 / 最后在线</th>
                  <th>绑定时间</th>
                  <th>受管状态</th>
                  <th>今日</th>
                  <th>家长授权</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((device) => (
                  <tr key={device.id}>
                    <td>
                      <div className="font-medium">{device.name}</div>
                      <div className="font-mono text-xs text-muted">{device.id}</div>
                      <div className="mt-1 text-xs text-muted">
                        {device.model || "型号未知"}
                        {device.androidVersion ? ` · Android ${device.androidVersion}` : ""}
                        {device.appVersion ? ` · App ${device.appVersion}` : ""}
                      </div>
                    </td>
                    <td>
                      <AppLink
                        to={`/families/${encodeURIComponent(device.familyId)}`}
                        className="btn-link text-sm"
                      >
                        {device.familyChildNickname || "（未填写昵称）"}
                      </AppLink>
                      <div className="font-mono text-xs text-muted">{device.familyId}</div>
                    </td>
                    <td className="whitespace-nowrap text-xs">
                      <div>
                        {device.online ? <Badge tone="leaf">在线</Badge> : <Badge>离线</Badge>}
                      </div>
                      <div className="mt-1 text-muted">{formatDateTime(device.lastSeenAt)}</div>
                    </td>
                    <td className="whitespace-nowrap text-xs text-muted">
                      {formatDateTime(device.boundAt)}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={device.guarded ? "leaf" : "danger"}>
                          {device.guarded ? "受守护" : "未守护"}
                        </Badge>
                        {device.suspendReason ? (
                          <Badge tone="danger">{device.suspendReason}</Badge>
                        ) : null}
                        <Badge>epoch {device.appliedEpoch ?? "—"}</Badge>
                      </div>
                    </td>
                    <td className="min-w-52 text-xs">
                      {device.today ? (
                        <>
                          <div>
                            已看 {formatMinutes(device.today.watchedSeconds)} · 剩余{" "}
                            {formatMinutes(device.today.remainingSeconds)} · 上限{" "}
                            {formatMinutes(device.today.allowedSeconds)}
                          </div>
                          <div className="mt-1 text-muted">
                            {device.today.locked ? "已锁定" : "未锁定"}
                            {device.today.gateOpen ? " · 门禁打开" : ""}
                            {device.today.restActive ? " · 休息中" : ""}
                            {" · "}
                            {device.today.day}
                          </div>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="whitespace-nowrap text-xs">
                      {device.activeUnlock ? (
                        <>
                          <Badge tone="accent">授权中</Badge>
                          <div className="mt-1 text-muted">
                            至 {formatDateTime(device.activeUnlock.endsAt)}
                          </div>
                        </>
                      ) : (
                        "—"
                      )}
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
              navigate(
                buildPath("/devices", {
                  familyId: familyId || undefined,
                  online: online || undefined,
                  page: nextPage,
                }),
              )
            }
          />
        </>
      ) : null}
    </div>
  );
}
