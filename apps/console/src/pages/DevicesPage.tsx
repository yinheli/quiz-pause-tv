import type { AdminDeviceListResponse } from "@quiz-pause/shared";
import { FilterIcon, XIcon } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";

import { adminApi } from "@/api";
import { AppLink } from "@/components/AppLink";
import {
  EmptyState,
  ErrorBanner,
  formatDateTime,
  formatMinutes,
  Loading,
  Pagination,
} from "@/components/ui";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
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
import { buildPath, navigate, useLocation } from "@/router";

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
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold text-foreground">设备</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          只读查看已绑定电视的在线状态、最后在线时间、受管状态与今日摘要。
        </p>
      </div>

      <ErrorBanner error={error} onRetry={() => setReloadKey((value) => value + 1)} />

      <Card>
        <CardContent>
          <form onSubmit={handleFilter}>
            <FieldGroup className="flex flex-row flex-wrap items-end gap-3">
              <Field className="min-w-56 flex-1">
                <FieldLabel htmlFor="device-family-filter">家庭 ID（familyId）</FieldLabel>
                <div className="font-mono">
                  <Input
                    id="device-family-filter"
                    value={familyInput}
                    onChange={(event) => setFamilyInput(event.target.value)}
                    placeholder="fam_..."
                  />
                </div>
              </Field>
              <Field className="w-full sm:w-40">
                <FieldLabel htmlFor="device-online-filter">在线状态</FieldLabel>
                <Select
                  value={onlineInput || "all"}
                  onValueChange={(value) => setOnlineInput(value === "all" ? "" : value)}
                >
                  <SelectTrigger id="device-online-filter" className="w-full">
                    <SelectValue placeholder="全部" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="all">全部</SelectItem>
                      <SelectItem value="true">在线</SelectItem>
                      <SelectItem value="false">离线</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Button type="submit">
                <FilterIcon data-icon="inline-start" />
                筛选
              </Button>
              {familyId || online ? (
                <Button type="button" variant="outline" onClick={() => navigate("/devices")}>
                  <XIcon data-icon="inline-start" />
                  清除
                </Button>
              ) : null}
            </FieldGroup>
          </form>
        </CardContent>
      </Card>

      {loading && !data ? (
        <Loading />
      ) : data && data.items.length === 0 ? (
        <EmptyState>没有符合条件的设备。</EmptyState>
      ) : data ? (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">设备</TableHead>
                <TableHead scope="col">家庭</TableHead>
                <TableHead scope="col">在线 / 最后在线</TableHead>
                <TableHead scope="col">绑定时间</TableHead>
                <TableHead scope="col">受管状态</TableHead>
                <TableHead scope="col">今日</TableHead>
                <TableHead scope="col">家长授权</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((device) => (
                <TableRow key={device.id}>
                  <TableCell>
                    <div className="font-medium">{device.name}</div>
                    <div className="font-mono text-xs text-muted-foreground">{device.id}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {device.model || "型号未知"}
                      {device.androidVersion ? ` · Android ${device.androidVersion}` : ""}
                      {device.appVersion ? ` · App ${device.appVersion}` : ""}
                    </div>
                  </TableCell>
                  <TableCell>
                    <AppLink
                      to={`/families/${encodeURIComponent(device.familyId)}`}
                      className={buttonVariants({ variant: "link", size: "sm" })}
                    >
                      {device.familyChildNickname || "（未填写昵称）"}
                    </AppLink>
                    <div className="font-mono text-xs text-muted-foreground">{device.familyId}</div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div className="text-xs">
                      {device.online ? (
                        <Badge variant="success">在线</Badge>
                      ) : (
                        <Badge variant="secondary">离线</Badge>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {formatDateTime(device.lastSeenAt)}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span className="text-xs text-muted-foreground">
                      {formatDateTime(device.boundAt)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <Badge variant={device.guarded ? "success" : "destructive"}>
                        {device.guarded ? "受守护" : "未守护"}
                      </Badge>
                      {device.suspendReason ? (
                        <Badge variant="destructive">{device.suspendReason}</Badge>
                      ) : null}
                      <Badge variant="secondary">epoch {device.appliedEpoch ?? "—"}</Badge>
                    </div>
                  </TableCell>
                  <TableCell className="min-w-52">
                    {device.today ? (
                      <div className="text-xs">
                        <div>
                          已看 {formatMinutes(device.today.watchedSeconds)} · 剩余{" "}
                          {formatMinutes(device.today.remainingSeconds)} · 上限{" "}
                          {formatMinutes(device.today.allowedSeconds)}
                        </div>
                        <div className="mt-1 text-muted-foreground">
                          {device.today.locked ? "已锁定" : "未锁定"}
                          {device.today.gateOpen ? " · 门禁打开" : ""}
                          {device.today.restActive ? " · 休息中" : ""}
                          {" · "}
                          {device.today.day}
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs">—</span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {device.activeUnlock ? (
                      <div className="text-xs">
                        <Badge variant="accent">授权中</Badge>
                        <div className="mt-1 text-muted-foreground">
                          至 {formatDateTime(device.activeUnlock.endsAt)}
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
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
