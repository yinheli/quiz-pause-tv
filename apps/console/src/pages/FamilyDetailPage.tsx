import type { AdminFamilyDetailDto, AdminUpdateMembershipRequest } from "@quiz-pause/shared";
import { type FormEvent, useEffect, useState } from "react";
import { adminApi } from "../api";
import { AppLink } from "../components/AppLink";
import {
  Badge,
  ErrorBanner,
  formatDateTime,
  formatMinutes,
  Loading,
  Notice,
} from "../components/ui";

const RULE_FIELDS = [
  ["D", "每日基础额度"],
  ["S", "单次连续观看上限"],
  ["B", "答对奖励"],
  ["H", "每日绝对硬上限"],
  ["R", "温馨提醒间隔"],
  ["T", "休息时间"],
] as const;

function toLocalInputValue(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function FamilyDetailPage({ familyId }: { familyId: string }) {
  const [data, setData] = useState<AdminFamilyDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [plan, setPlan] = useState<"free" | "member">("free");
  const [expiresInput, setExpiresInput] = useState("");
  const [savingMembership, setSavingMembership] = useState(false);
  const [membershipError, setMembershipError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const currentReload = reloadKey;
    let cancelled = false;
    setLoading(true);
    setError(null);
    adminApi
      .getFamily(familyId)
      .then((result) => {
        if (cancelled || currentReload !== reloadKey) return;
        setData(result);
        setPlan(result.family.membership.plan);
        setExpiresInput(toLocalInputValue(result.family.membership.expiresAt));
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
  }, [familyId, reloadKey]);

  async function handleMembershipSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingMembership(true);
    setMembershipError(null);
    setNotice(null);
    try {
      let expiresAt: string | null = null;
      if (plan === "member" && expiresInput) {
        const parsed = new Date(expiresInput);
        if (Number.isNaN(parsed.getTime())) {
          throw new Error("有效期时间格式无效，请重新选择。");
        }
        expiresAt = parsed.toISOString();
      }
      const body: AdminUpdateMembershipRequest =
        plan === "free" ? { plan: "free", expiresAt: null } : { plan: "member", expiresAt };
      const response = await adminApi.updateMembership(familyId, body);
      setNotice(
        `会员状态已更新：${response.family.membership.active ? "会员生效中" : "免费 / 未生效"}`,
      );
      setReloadKey((value) => value + 1);
    } catch (caught) {
      setMembershipError(caught);
    } finally {
      setSavingMembership(false);
    }
  }

  if (loading && !data) return <Loading label="正在读取家庭详情…" />;
  if (error && !data) {
    return (
      <div className="space-y-4">
        <ErrorBanner error={error} onRetry={() => setReloadKey((value) => value + 1)} />
        <AppLink to="/families" className="btn btn-secondary">
          返回家庭列表
        </AppLink>
      </div>
    );
  }
  if (!data) return null;

  const { family, rules, parent, managedApps } = data;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <AppLink to="/families" className="btn-link text-sm">
            ← 返回家庭列表
          </AppLink>
          <h1 className="mt-1 text-2xl font-bold text-ink">
            家庭 {family.childNickname || "（未填写昵称）"}
          </h1>
          <p className="mt-1 font-mono text-xs text-muted">{family.id}</p>
        </div>
        <AppLink
          to={`/devices?familyId=${encodeURIComponent(family.id)}`}
          className="btn btn-secondary"
        >
          查看该家庭设备
        </AppLink>
      </div>

      <ErrorBanner error={error} onRetry={() => setReloadKey((value) => value + 1)} />

      <section className="card p-5">
        <h2 className="text-base font-bold">家庭与家长</h2>
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs text-muted">孩子昵称</dt>
            <dd className="mt-1 font-medium">{family.childNickname || "（未填写）"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">年龄档</dt>
            <dd className="mt-1 font-medium">{family.ageTier}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">当前模式</dt>
            <dd className="mt-1 font-medium">
              {family.mode === "challenge" ? "挑战模式" : "温馨提醒"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">epoch</dt>
            <dd className="mt-1 font-mono">{family.epoch}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">会员方案</dt>
            <dd className="mt-1 font-medium">
              {family.membership.plan} · {family.membership.active ? "生效中" : "未生效"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">会员到期时间</dt>
            <dd className="mt-1 font-medium">
              {family.membership.expiresAt
                ? formatDateTime(family.membership.expiresAt)
                : "永久 / 无"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">家长</dt>
            <dd className="mt-1 font-medium">
              {parent.displayName}
              <span className="block font-mono text-xs font-normal text-muted">{parent.id}</span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">创建 / 更新</dt>
            <dd className="mt-1 text-xs leading-relaxed text-muted">
              {formatDateTime(family.createdAt)}
              <br />
              {formatDateTime(family.updatedAt)}
            </dd>
          </div>
        </dl>
      </section>

      <section className="card p-5">
        <h2 className="text-base font-bold">会员标记切换（测试用）</h2>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          有效会员状态变化会让家庭 epoch +1。member
          方案的有效期留空表示永久；填写过去时间可模拟到期，
          服务端读取时会按当前时间惰性降级为免费。
        </p>
        <form onSubmit={handleMembershipSubmit} className="mt-4 space-y-4">
          <ErrorBanner error={membershipError} />
          {notice ? <Notice>{notice}</Notice> : null}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="field-label" htmlFor="membership-plan">
                方案
              </label>
              <select
                id="membership-plan"
                className="field-input"
                value={plan}
                onChange={(event) => setPlan(event.target.value as "free" | "member")}
              >
                <option value="free">free（免费）</option>
                <option value="member">member（会员）</option>
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="membership-expires">
                有效期 expiresAt（仅 member 可填）
              </label>
              <input
                id="membership-expires"
                type="datetime-local"
                className="field-input"
                value={expiresInput}
                onChange={(event) => setExpiresInput(event.target.value)}
                disabled={plan === "free"}
              />
              <p className="mt-1 text-xs text-muted">留空 = 永久会员；按浏览器本地时间输入。</p>
            </div>
            <div className="flex items-end">
              <button type="submit" className="btn btn-primary" disabled={savingMembership}>
                {savingMembership ? "保存中…" : "保存会员标记"}
              </button>
            </div>
          </div>
        </form>
      </section>

      <section className="card p-5">
        <h2 className="text-base font-bold">生效规则与校验</h2>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <Badge tone={rules.editable ? "leaf" : "neutral"}>
            {rules.editable ? "会员可自定义" : "免费预设只读"}
          </Badge>
          <Badge tone={rules.customRulesActive ? "accent" : "neutral"}>
            {rules.customRulesActive ? "自定义规则生效中" : "使用预设规则"}
          </Badge>
          <Badge>validation: {rules.validation.ok ? "ok" : "invalid"}</Badge>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {RULE_FIELDS.map(([key, label]) => (
            <div key={key} className="rounded-lg border border-line bg-paper px-3 py-2 text-sm">
              <div className="text-xs text-muted">
                {label}（{key}）
              </div>
              <div className="mt-1 font-mono">
                生效 {rules.rules[key]} / 保存 {rules.storedRules[key]} 分钟
              </div>
            </div>
          ))}
        </div>
        {rules.validation.errors.length > 0 ? (
          <p className="mt-3 text-sm text-danger">校验错误：{rules.validation.errors.join("；")}</p>
        ) : null}
        {rules.validation.warnings.length > 0 ? (
          <p className="mt-2 text-sm text-muted">
            校验警告：{rules.validation.warnings.join("；")}
          </p>
        ) : null}
      </section>

      <section className="card p-5">
        <h2 className="text-base font-bold">受管视频应用</h2>
        <div className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <h3 className="text-xs font-semibold text-muted">
              内置（{managedApps.builtin.length}）
            </h3>
            <ul className="mt-2 space-y-1">
              {managedApps.builtin.map((app) => (
                <li key={app.packageName}>
                  {app.displayName}
                  <span className="ml-1 font-mono text-xs text-muted">{app.packageName}</span>
                </li>
              ))}
              {managedApps.builtin.length === 0 ? <li className="text-muted">—</li> : null}
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-semibold text-muted">
              自定义（{managedApps.custom.length}）
            </h3>
            <ul className="mt-2 space-y-1">
              {managedApps.custom.map((app) => (
                <li key={app.packageName}>
                  {app.displayName}
                  <span className="ml-1 font-mono text-xs text-muted">{app.packageName}</span>
                </li>
              ))}
              {managedApps.custom.length === 0 ? <li className="text-muted">—</li> : null}
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-semibold text-muted">
              生效（{managedApps.effective.length}）
            </h3>
            <ul className="mt-2 space-y-1">
              {managedApps.effective.map((app) => (
                <li key={app.packageName}>
                  {app.displayName}
                  <span className="ml-1 text-xs text-muted">({app.source})</span>
                </li>
              ))}
              {managedApps.effective.length === 0 ? <li className="text-muted">—</li> : null}
            </ul>
          </div>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="text-base font-bold">设备（{family.devices.length}）</h2>
        {family.devices.length === 0 ? (
          <p className="mt-3 text-sm text-muted">该家庭还没有绑定设备。</p>
        ) : (
          <div className="table-wrap mt-4">
            <table className="data-table">
              <thead>
                <tr>
                  <th>设备</th>
                  <th>在线</th>
                  <th>受管状态</th>
                  <th>最后在线</th>
                  <th>今日</th>
                  <th>家长授权</th>
                </tr>
              </thead>
              <tbody>
                {family.devices.map((device) => (
                  <tr key={device.id}>
                    <td>
                      <div className="font-medium">{device.name}</div>
                      <div className="font-mono text-xs text-muted">{device.id}</div>
                    </td>
                    <td>
                      {device.online ? (
                        <Badge tone="leaf">在线</Badge>
                      ) : (
                        <Badge tone="neutral">离线</Badge>
                      )}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={device.guarded ? "leaf" : "danger"}>
                          {device.guarded ? "受守护" : "未守护"}
                        </Badge>
                        {device.suspendReason ? (
                          <Badge tone="danger">{device.suspendReason}</Badge>
                        ) : null}
                      </div>
                    </td>
                    <td className="whitespace-nowrap text-xs text-muted">
                      {formatDateTime(device.lastSeenAt)}
                    </td>
                    <td className="whitespace-nowrap text-xs">
                      {device.today
                        ? `已看 ${formatMinutes(device.today.watchedSeconds)} · 剩余 ${formatMinutes(
                            device.today.remainingSeconds,
                          )}`
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap text-xs">
                      {device.activeUnlock
                        ? `至 ${formatDateTime(device.activeUnlock.endsAt)}`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
