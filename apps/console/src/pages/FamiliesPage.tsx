import type { AdminFamilyListResponse } from "@quiz-pause/shared";
import { EyeIcon, SearchIcon, XIcon } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";

import { adminApi } from "@/api";
import { AppLink } from "@/components/AppLink";
import { EmptyState, ErrorBanner, formatDateTime, Loading, Pagination } from "@/components/ui";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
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

function membershipBadge(membership: {
  plan: "free" | "member";
  active: boolean;
  expiresAt: string | null;
}) {
  if (membership.plan === "member" && membership.active) {
    return (
      <div className="flex flex-col items-start gap-1">
        <Badge variant="success">会员</Badge>
        <div className="text-xs text-muted-foreground">
          {membership.expiresAt ? `至 ${formatDateTime(membership.expiresAt)}` : "永久"}
        </div>
      </div>
    );
  }
  if (membership.plan === "member") {
    return (
      <div className="flex flex-col items-start gap-1">
        <Badge variant="destructive">会员已失效</Badge>
        <div className="text-xs text-muted-foreground">
          {membership.expiresAt ? `到期 ${formatDateTime(membership.expiresAt)}` : "未生效"}
        </div>
      </div>
    );
  }
  return <Badge variant="secondary">免费</Badge>;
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
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold text-foreground">家庭</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          只读查看家庭、规则与会员状态；进入详情可手工切换会员标记（用于测试开通与到期）。
        </p>
      </div>

      <ErrorBanner error={error} onRetry={() => setReloadKey((value) => value + 1)} />

      <Card>
        <CardContent>
          <form onSubmit={handleSearch}>
            <FieldGroup className="flex flex-row flex-wrap items-end gap-3">
              <Field className="min-w-56 flex-1">
                <FieldLabel htmlFor="family-query">搜索孩子昵称 / 家长显示名 / 家庭 ID</FieldLabel>
                <Input
                  id="family-query"
                  value={queryInput}
                  onChange={(event) => setQueryInput(event.target.value)}
                  placeholder="输入关键词"
                />
              </Field>
              <Button type="submit">
                <SearchIcon data-icon="inline-start" />
                搜索
              </Button>
              {query ? (
                <Button type="button" variant="outline" onClick={() => navigate("/families")}>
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
        <EmptyState>没有找到家庭。</EmptyState>
      ) : data ? (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">家庭 ID</TableHead>
                <TableHead scope="col">孩子</TableHead>
                <TableHead scope="col">年龄档</TableHead>
                <TableHead scope="col">会员</TableHead>
                <TableHead scope="col">设备</TableHead>
                <TableHead scope="col">epoch</TableHead>
                <TableHead scope="col">家长</TableHead>
                <TableHead scope="col">创建时间</TableHead>
                <TableHead scope="col">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((family) => (
                <TableRow key={family.id}>
                  <TableCell className="whitespace-nowrap">
                    <span className="font-mono text-xs">{family.id}</span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {family.childNickname || "（未填写）"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{family.ageTier}</TableCell>
                  <TableCell>{membershipBadge(family.membership)}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {family.deviceCount} 台（在线 {family.onlineDeviceCount}）
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span className="font-mono text-xs">{family.epoch}</span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div>{family.parentDisplayName}</div>
                    <div className="font-mono text-xs text-muted-foreground">{family.parentId}</div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span className="text-xs text-muted-foreground">
                      {formatDateTime(family.createdAt)}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <AppLink
                      to={`/families/${encodeURIComponent(family.id)}`}
                      className={buttonVariants({ variant: "link", size: "sm" })}
                    >
                      <EyeIcon data-icon="inline-start" />
                      查看
                    </AppLink>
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
              navigate(buildPath("/families", { query: query || undefined, page: nextPage }))
            }
          />
        </>
      ) : null}
    </div>
  );
}
