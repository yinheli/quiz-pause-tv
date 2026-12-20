import type {
  AdminManagedAppCreateRequest,
  AdminManagedAppDto,
  AdminManagedAppListResponse,
  AdminManagedAppUpdateRequest,
} from "@quiz-pause/shared";
import { PencilIcon, PlusIcon, SaveIcon, Trash2Icon, XIcon } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";

import { adminApi } from "@/api";
import { EmptyState, ErrorBanner, formatDateTime, Loading, Notice } from "@/components/ui";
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
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface AppFormState {
  packageName: string;
  displayName: string;
  enabled: boolean;
  sortOrder: string;
}

const EMPTY_FORM: AppFormState = {
  packageName: "",
  displayName: "",
  enabled: true,
  sortOrder: "0",
};

interface AppFormErrors {
  packageName?: string;
  displayName?: string;
  sortOrder?: string;
}

export function ManagedAppsPage() {
  const [data, setData] = useState<AdminManagedAppListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<AppFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<unknown>(null);
  const [fieldErrors, setFieldErrors] = useState<AppFormErrors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminManagedAppDto | null>(null);

  useEffect(() => {
    const currentReload = reloadKey;
    let cancelled = false;
    setLoading(true);
    setError(null);
    adminApi
      .listManagedApps()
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
  }, [reloadKey]);

  function resetForm() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setFieldErrors({});
  }

  function startEdit(app: AdminManagedAppDto) {
    setEditingId(app.id);
    setForm({
      packageName: app.packageName,
      displayName: app.displayName,
      enabled: app.enabled,
      sortOrder: String(app.sortOrder),
    });
    setFormError(null);
    setFieldErrors({});
    setNotice(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setNotice(null);
    const packageName = form.packageName.trim();
    const displayName = form.displayName.trim();
    const errors: AppFormErrors = {};
    if (!packageName) errors.packageName = "packageName 不能为空。";
    if (!displayName) errors.displayName = "displayName 不能为空。";
    if (!/^-?\d+$/.test(form.sortOrder.trim())) errors.sortOrder = "sortOrder 必须是整数。";
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const sortOrder = Number.parseInt(form.sortOrder.trim(), 10);
    setSaving(true);
    try {
      if (editingId) {
        const body: AdminManagedAppUpdateRequest = {
          packageName,
          displayName,
          enabled: form.enabled,
          sortOrder,
        };
        await adminApi.updateManagedApp(editingId, body);
        setNotice(`已更新受管应用 ${displayName}`);
      } else {
        const body: AdminManagedAppCreateRequest = {
          packageName,
          displayName,
          enabled: form.enabled,
          sortOrder,
        };
        await adminApi.createManagedApp(body);
        setNotice(`已新增受管应用 ${displayName}`);
      }
      resetForm();
      setReloadKey((value) => value + 1);
    } catch (caught) {
      setFormError(caught);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(app: AdminManagedAppDto) {
    setDeletingId(app.id);
    setError(null);
    try {
      await adminApi.deleteManagedApp(app.id);
      if (editingId === app.id) resetForm();
      setNotice(`已删除受管应用 ${app.displayName}`);
      setReloadKey((value) => value + 1);
    } catch (caught) {
      setError(caught);
    } finally {
      setDeletingId(null);
    }
  }

  const SubmitIcon = editingId ? SaveIcon : PlusIcon;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold text-foreground">受管应用（内置默认列表）</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          运营后台维护内置受管视频应用目录；任何新增、修改或删除都会让所有家庭 epoch +1，
          电视下次拉取配置即更新。家庭自定义列表不受影响。
        </p>
      </div>

      <ErrorBanner error={error} onRetry={() => setReloadKey((value) => value + 1)} />
      {notice ? <Notice>{notice}</Notice> : null}

      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            {editingId ? `编辑受管应用 ${editingId}` : "新增受管应用"}
          </CardTitle>
          {editingId ? (
            <CardAction>
              <Button type="button" variant="outline" size="sm" onClick={resetForm}>
                <XIcon data-icon="inline-start" />
                取消编辑
              </Button>
            </CardAction>
          ) : null}
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <ErrorBanner error={formError} />
            <FieldGroup className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field data-invalid={Boolean(fieldErrors.packageName)}>
                <FieldLabel htmlFor="app-package">packageName（Android 包名）</FieldLabel>
                <div className="font-mono">
                  <Input
                    id="app-package"
                    value={form.packageName}
                    onChange={(event) => {
                      setForm({ ...form, packageName: event.target.value });
                      if (fieldErrors.packageName) {
                        setFieldErrors({ ...fieldErrors, packageName: undefined });
                      }
                    }}
                    placeholder="com.example.video"
                    aria-invalid={Boolean(fieldErrors.packageName)}
                  />
                </div>
                {fieldErrors.packageName ? (
                  <FieldError>{fieldErrors.packageName}</FieldError>
                ) : null}
              </Field>
              <Field data-invalid={Boolean(fieldErrors.displayName)}>
                <FieldLabel htmlFor="app-display-name">displayName</FieldLabel>
                <Input
                  id="app-display-name"
                  value={form.displayName}
                  onChange={(event) => {
                    setForm({ ...form, displayName: event.target.value });
                    if (fieldErrors.displayName) {
                      setFieldErrors({ ...fieldErrors, displayName: undefined });
                    }
                  }}
                  placeholder="示例视频"
                  aria-invalid={Boolean(fieldErrors.displayName)}
                />
                {fieldErrors.displayName ? (
                  <FieldError>{fieldErrors.displayName}</FieldError>
                ) : null}
              </Field>
              <Field data-invalid={Boolean(fieldErrors.sortOrder)}>
                <FieldLabel htmlFor="app-sort-order">sortOrder（整数，升序）</FieldLabel>
                <Input
                  id="app-sort-order"
                  value={form.sortOrder}
                  onChange={(event) => {
                    setForm({ ...form, sortOrder: event.target.value });
                    if (fieldErrors.sortOrder) {
                      setFieldErrors({ ...fieldErrors, sortOrder: undefined });
                    }
                  }}
                  placeholder="0"
                  aria-invalid={Boolean(fieldErrors.sortOrder)}
                />
                {fieldErrors.sortOrder ? <FieldError>{fieldErrors.sortOrder}</FieldError> : null}
              </Field>
              <Field orientation="horizontal" className="items-end gap-2">
                <Checkbox
                  id="app-enabled"
                  className="mb-0.5"
                  checked={form.enabled}
                  onCheckedChange={(checked) => setForm({ ...form, enabled: checked === true })}
                />
                <FieldLabel htmlFor="app-enabled" className="flex-1">
                  enabled（启用）
                </FieldLabel>
                <Button type="submit" disabled={saving}>
                  <SubmitIcon data-icon="inline-start" />
                  {saving ? "保存中…" : editingId ? "保存修改" : "新增"}
                </Button>
              </Field>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>

      {loading && !data ? (
        <Loading />
      ) : data && data.items.length === 0 ? (
        <EmptyState>还没有内置受管应用。</EmptyState>
      ) : data ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">排序</TableHead>
              <TableHead scope="col">packageName</TableHead>
              <TableHead scope="col">displayName</TableHead>
              <TableHead scope="col">启用</TableHead>
              <TableHead scope="col">更新时间</TableHead>
              <TableHead scope="col">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((app) => (
              <TableRow key={app.id}>
                <TableCell className="whitespace-nowrap">
                  <span className="font-mono text-xs">{app.sortOrder}</span>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <span className="font-mono text-xs">{app.packageName}</span>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <span className="font-medium">{app.displayName}</span>
                </TableCell>
                <TableCell>
                  {app.enabled ? (
                    <Badge variant="success">启用</Badge>
                  ) : (
                    <Badge variant="secondary">停用</Badge>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <span className="text-xs text-muted-foreground">
                    {formatDateTime(app.updatedAt)}
                  </span>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    <Button type="button" variant="link" size="sm" onClick={() => startEdit(app)}>
                      <PencilIcon data-icon="inline-start" />
                      编辑
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={deletingId === app.id}
                      onClick={() => setDeleteTarget(app)}
                    >
                      <Trash2Icon data-icon="inline-start" />
                      {deletingId === app.id ? "删除中…" : "删除"}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确定删除受管应用「{deleteTarget?.displayName}」？</AlertDialogTitle>
            <AlertDialogDescription>所有家庭的 epoch 会递增。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleteTarget) void handleDelete(deleteTarget);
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
