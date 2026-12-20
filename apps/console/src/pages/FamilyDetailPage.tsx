import type { AdminFamilyDetailDto, AdminUpdateMembershipRequest } from "@quiz-pause/shared";
import { ArrowLeftIcon, MonitorSmartphoneIcon, SaveIcon } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";

import { adminApi } from "@/api";
import { AppLink } from "@/components/AppLink";
import {
  EmptyState,
  ErrorBanner,
  formatDateTime,
  formatMinutes,
  Loading,
  Notice,
} from "@/components/ui";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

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
  const [expiresError, setExpiresError] = useState<string | null>(null);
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
    setMembershipError(null);
    setNotice(null);
    let expiresAt: string | null = null;
    if (plan === "member" && expiresInput) {
      const parsed = new Date(expiresInput);
      if (Number.isNaN(parsed.getTime())) {
        setExpiresError("有效期时间格式无效，请重新选择。");
        return;
      }
      expiresAt = parsed.toISOString();
    }
    setExpiresError(null);
    setSavingMembership(true);
    try {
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
      <div className="flex flex-col gap-4">
        <ErrorBanner error={error} onRetry={() => setReloadKey((value) => value + 1)} />
        <AppLink to="/families" className={buttonVariants({ variant: "outline" })}>
          <ArrowLeftIcon data-icon="inline-start" />
          返回家庭列表
        </AppLink>
      </div>
    );
  }
  if (!data) return null;

  const { family, rules, parent, managedApps } = data;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <AppLink to="/families" className={buttonVariants({ variant: "link", size: "sm" })}>
            <ArrowLeftIcon data-icon="inline-start" />
            返回家庭列表
          </AppLink>
          <h1 className="mt-1 text-2xl font-bold text-foreground">
            家庭 {family.childNickname || "（未填写昵称）"}
          </h1>
          <p className="mt-1 font-mono text-xs text-muted-foreground">{family.id}</p>
        </div>
        <AppLink
          to={`/devices?familyId=${encodeURIComponent(family.id)}`}
          className={buttonVariants({ variant: "outline" })}
        >
          <MonitorSmartphoneIcon data-icon="inline-start" />
          查看该家庭设备
        </AppLink>
      </div>

      <ErrorBanner error={error} onRetry={() => setReloadKey((value) => value + 1)} />

      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            家庭与家长
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-xs text-muted-foreground">孩子昵称</dt>
              <dd className="mt-1 font-medium">{family.childNickname || "（未填写）"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">年龄档</dt>
              <dd className="mt-1 font-medium">{family.ageTier}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">当前模式</dt>
              <dd className="mt-1 font-medium">
                {family.mode === "challenge" ? "挑战模式" : "温馨提醒"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">epoch</dt>
              <dd className="mt-1 font-mono">{family.epoch}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">会员方案</dt>
              <dd className="mt-1 font-medium">
                {family.membership.plan} · {family.membership.active ? "生效中" : "未生效"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">会员到期时间</dt>
              <dd className="mt-1 font-medium">
                {family.membership.expiresAt
                  ? formatDateTime(family.membership.expiresAt)
                  : "永久 / 无"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">家长</dt>
              <dd className="mt-1 font-medium">
                {parent.displayName}
                <span className="block font-mono text-xs font-normal text-muted-foreground">
                  {parent.id}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">创建 / 更新</dt>
              <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {formatDateTime(family.createdAt)}
                <br />
                {formatDateTime(family.updatedAt)}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            会员标记切换（测试用）
          </CardTitle>
          <CardDescription>
            有效会员状态变化会让家庭 epoch +1。member
            方案的有效期留空表示永久；填写过去时间可模拟到期，
            服务端读取时会按当前时间惰性降级为免费。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleMembershipSubmit} className="flex flex-col gap-4">
            <ErrorBanner error={membershipError} />
            {notice ? <Notice>{notice}</Notice> : null}
            <FieldGroup className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="membership-plan">方案</FieldLabel>
                <Select value={plan} onValueChange={(value) => setPlan(value as "free" | "member")}>
                  <SelectTrigger id="membership-plan" className="w-full">
                    <SelectValue placeholder="免费" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="free">free（免费）</SelectItem>
                      <SelectItem value="member">member（会员）</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field data-disabled={plan === "free"} data-invalid={expiresError !== null}>
                <FieldLabel htmlFor="membership-expires">
                  有效期 expiresAt（仅 member 可填）
                </FieldLabel>
                <Input
                  id="membership-expires"
                  type="datetime-local"
                  value={expiresInput}
                  onChange={(event) => {
                    setExpiresInput(event.target.value);
                    if (expiresError) setExpiresError(null);
                  }}
                  disabled={plan === "free"}
                  aria-invalid={expiresError !== null}
                />
                <FieldDescription>留空 = 永久会员；按浏览器本地时间输入。</FieldDescription>
                {expiresError ? <FieldError>{expiresError}</FieldError> : null}
              </Field>
            </FieldGroup>
            <div className="flex justify-end">
              <Button type="submit" disabled={savingMembership}>
                <SaveIcon data-icon="inline-start" />
                {savingMembership ? "保存中…" : "保存会员标记"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            生效规则与校验
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            <Badge variant={rules.editable ? "success" : "secondary"}>
              {rules.editable ? "会员可自定义" : "免费预设只读"}
            </Badge>
            <Badge variant={rules.customRulesActive ? "accent" : "secondary"}>
              {rules.customRulesActive ? "自定义规则生效中" : "使用预设规则"}
            </Badge>
            <Badge variant="secondary">validation: {rules.validation.ok ? "ok" : "invalid"}</Badge>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {RULE_FIELDS.map(([key, label]) => (
              <div
                key={key}
                className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
              >
                <div className="text-xs text-muted-foreground">
                  {label}（{key}）
                </div>
                <div className="mt-1 font-mono">
                  生效 {rules.rules[key]} / 保存 {rules.storedRules[key]} 分钟
                </div>
              </div>
            ))}
          </div>
          {rules.validation.errors.length > 0 ? (
            <p className="mt-3 text-sm text-destructive">
              校验错误：{rules.validation.errors.join("；")}
            </p>
          ) : null}
          {rules.validation.warnings.length > 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              校验警告：{rules.validation.warnings.join("；")}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            受管视频应用
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <h3 className="text-xs font-semibold text-muted-foreground">
                内置（{managedApps.builtin.length}）
              </h3>
              <ul className="mt-2 flex flex-col gap-1">
                {managedApps.builtin.map((app) => (
                  <li key={app.packageName}>
                    {app.displayName}
                    <span className="ml-1 font-mono text-xs text-muted-foreground">
                      {app.packageName}
                    </span>
                  </li>
                ))}
                {managedApps.builtin.length === 0 ? (
                  <li className="text-muted-foreground">—</li>
                ) : null}
              </ul>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-muted-foreground">
                自定义（{managedApps.custom.length}）
              </h3>
              <ul className="mt-2 flex flex-col gap-1">
                {managedApps.custom.map((app) => (
                  <li key={app.packageName}>
                    {app.displayName}
                    <span className="ml-1 font-mono text-xs text-muted-foreground">
                      {app.packageName}
                    </span>
                  </li>
                ))}
                {managedApps.custom.length === 0 ? (
                  <li className="text-muted-foreground">—</li>
                ) : null}
              </ul>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-muted-foreground">
                生效（{managedApps.effective.length}）
              </h3>
              <ul className="mt-2 flex flex-col gap-1">
                {managedApps.effective.map((app) => (
                  <li key={app.packageName}>
                    {app.displayName}
                    <span className="ml-1 text-xs text-muted-foreground">({app.source})</span>
                  </li>
                ))}
                {managedApps.effective.length === 0 ? (
                  <li className="text-muted-foreground">—</li>
                ) : null}
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            设备（{family.devices.length}）
          </CardTitle>
        </CardHeader>
        <CardContent>
          {family.devices.length === 0 ? (
            <EmptyState>该家庭还没有绑定设备。</EmptyState>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">设备</TableHead>
                  <TableHead scope="col">在线</TableHead>
                  <TableHead scope="col">受管状态</TableHead>
                  <TableHead scope="col">最后在线</TableHead>
                  <TableHead scope="col">今日</TableHead>
                  <TableHead scope="col">家长授权</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {family.devices.map((device) => (
                  <TableRow key={device.id}>
                    <TableCell>
                      <div className="font-medium">{device.name}</div>
                      <div className="font-mono text-xs text-muted-foreground">{device.id}</div>
                    </TableCell>
                    <TableCell>
                      {device.online ? (
                        <Badge variant="success">在线</Badge>
                      ) : (
                        <Badge variant="secondary">离线</Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        <Badge variant={device.guarded ? "success" : "destructive"}>
                          {device.guarded ? "受守护" : "未守护"}
                        </Badge>
                        {device.suspendReason ? (
                          <Badge variant="destructive">{device.suspendReason}</Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className="text-xs text-muted-foreground">
                        {formatDateTime(device.lastSeenAt)}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className="text-xs">
                        {device.today
                          ? `已看 ${formatMinutes(device.today.watchedSeconds)} · 剩余 ${formatMinutes(
                              device.today.remainingSeconds,
                            )}`
                          : "—"}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className="text-xs">
                        {device.activeUnlock
                          ? `至 ${formatDateTime(device.activeUnlock.endsAt)}`
                          : "—"}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
