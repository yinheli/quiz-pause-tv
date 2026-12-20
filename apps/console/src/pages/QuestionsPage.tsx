import type { AdminQuestionListResponse } from "@quiz-pause/shared";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";

import { adminApi } from "@/api";
import { AppLink } from "@/components/AppLink";
import { EmptyState, ErrorBanner, Loading, Notice, Pagination } from "@/components/ui";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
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

export function QuestionsPage() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const tier = params.get("tier") ?? "";
  const level = params.get("level") ?? "";
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const saved = params.get("saved");

  const [data, setData] = useState<AdminQuestionListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const currentReload = reloadKey;
    let cancelled = false;
    setLoading(true);
    setError(null);
    adminApi
      .listQuestions({
        tier: tier || undefined,
        level: level || undefined,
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
  }, [tier, level, page, reloadKey]);

  function updateFilter(next: { tier?: string; level?: string; page?: number }) {
    navigate(
      buildPath("/questions", {
        tier: next.tier ?? tier,
        level: next.level ?? level,
        page: next.page ?? 1,
      }),
    );
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    setError(null);
    try {
      await adminApi.deleteQuestion(id);
      if (data && data.items.length === 1 && page > 1) {
        updateFilter({ page: page - 1 });
      } else {
        setReloadKey((value) => value + 1);
      }
    } catch (caught) {
      setError(caught);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">题库管理</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            维护年龄档、难度、题面、选项、解释与插画/音频引用；变更后立即用于取题与判分。
          </p>
        </div>
        <AppLink to="/questions/new" className={buttonVariants({ variant: "default" })}>
          <PlusIcon data-icon="inline-start" />
          新增题目
        </AppLink>
      </div>

      {saved ? <Notice>已保存题目 {saved}</Notice> : null}
      <ErrorBanner error={error} onRetry={() => setReloadKey((value) => value + 1)} />

      <Card>
        <CardContent>
          <FieldGroup className="flex flex-row flex-wrap items-end gap-4">
            <Field className="w-full sm:w-44">
              <FieldLabel htmlFor="filter-tier">年龄档</FieldLabel>
              <Select
                value={tier || "all"}
                onValueChange={(value) => updateFilter({ tier: value === "all" ? "" : value })}
              >
                <SelectTrigger id="filter-tier" className="w-full">
                  <SelectValue placeholder="全部" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="all">全部</SelectItem>
                    <SelectItem value="3-5">3–5 岁</SelectItem>
                    <SelectItem value="6-8">6–8 岁</SelectItem>
                    <SelectItem value="9-10">9–10 岁</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field className="w-full sm:w-44">
              <FieldLabel htmlFor="filter-level">难度</FieldLabel>
              <Select
                value={level || "all"}
                onValueChange={(value) => updateFilter({ level: value === "all" ? "" : value })}
              >
                <SelectTrigger id="filter-level" className="w-full">
                  <SelectValue placeholder="全部" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="all">全部</SelectItem>
                    <SelectItem value="normal">normal</SelectItem>
                    <SelectItem value="easy">easy</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <p className="pb-1 text-sm text-muted-foreground">
              当前筛选：{tier || "全部年龄档"} · {level || "全部难度"}
            </p>
          </FieldGroup>
        </CardContent>
      </Card>

      {loading && !data ? (
        <Loading />
      ) : data && data.items.length === 0 ? (
        <EmptyState>没有符合条件的题目。</EmptyState>
      ) : data ? (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">ID</TableHead>
                <TableHead scope="col">年龄档</TableHead>
                <TableHead scope="col">难度</TableHead>
                <TableHead scope="col">题型</TableHead>
                <TableHead scope="col">题面</TableHead>
                <TableHead scope="col">选项 / 正确答案</TableHead>
                <TableHead scope="col">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((question) => {
                const correct = question.options.find((option) => option.correct);
                return (
                  <TableRow key={question.id}>
                    <TableCell className="whitespace-nowrap">
                      <span className="font-mono text-xs">{question.id}</span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{question.tier}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge variant="secondary">{question.level}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className="font-mono text-xs">{question.optionStyle}</span>
                    </TableCell>
                    <TableCell className="max-w-96 min-w-64 whitespace-normal">
                      {question.prompt}
                    </TableCell>
                    <TableCell className="min-w-44 whitespace-normal">
                      <div>{question.options.length} 个选项</div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        正确：
                        {correct
                          ? `${correct.label}（#${question.options.indexOf(correct)}）`
                          : "—"}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <AppLink
                          to={`/questions/${encodeURIComponent(question.id)}/edit`}
                          className={buttonVariants({ variant: "link", size: "sm" })}
                        >
                          <PencilIcon data-icon="inline-start" />
                          编辑
                        </AppLink>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={deletingId === question.id}
                          onClick={() => setDeleteTargetId(question.id)}
                        >
                          <Trash2Icon data-icon="inline-start" />
                          {deletingId === question.id ? "删除中…" : "删除"}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            onChange={(nextPage) => updateFilter({ page: nextPage })}
          />
        </>
      ) : null}

      <AlertDialog
        open={deleteTargetId !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTargetId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确定删除题目 {deleteTargetId}？</AlertDialogTitle>
            <AlertDialogDescription>删除后无法恢复。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleteTargetId) void handleDelete(deleteTargetId);
              }}
            >
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
