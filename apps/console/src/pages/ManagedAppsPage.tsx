import type {
  AdminManagedAppCreateRequest,
  AdminManagedAppDto,
  AdminManagedAppListResponse,
  AdminManagedAppUpdateRequest,
} from "@quiz-pause/shared";
import { type FormEvent, useEffect, useState } from "react";
import { adminApi } from "../api";
import { Badge, EmptyState, ErrorBanner, formatDateTime, Loading, Notice } from "../components/ui";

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

export function ManagedAppsPage() {
  const [data, setData] = useState<AdminManagedAppListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<AppFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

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
    setNotice(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setNotice(null);
    const packageName = form.packageName.trim();
    const displayName = form.displayName.trim();
    if (!packageName || !displayName) {
      setFormError(new Error("packageName 和 displayName 不能为空。"));
      return;
    }
    if (!/^-?\d+$/.test(form.sortOrder.trim())) {
      setFormError(new Error("sortOrder 必须是整数。"));
      return;
    }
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
    if (!window.confirm(`确定删除受管应用「${app.displayName}」？所有家庭的 epoch 会递增。`)) {
      return;
    }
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

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-ink">受管应用（内置默认列表）</h1>
        <p className="mt-1 text-sm text-muted">
          运营后台维护内置受管视频应用目录；任何新增、修改或删除都会让所有家庭 epoch +1，
          电视下次拉取配置即更新。家庭自定义列表不受影响。
        </p>
      </div>

      <ErrorBanner error={error} onRetry={() => setReloadKey((value) => value + 1)} />
      {notice ? <Notice>{notice}</Notice> : null}

      <form onSubmit={handleSubmit} className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">
            {editingId ? `编辑受管应用 ${editingId}` : "新增受管应用"}
          </h2>
          {editingId ? (
            <button type="button" className="btn btn-secondary" onClick={resetForm}>
              取消编辑
            </button>
          ) : null}
        </div>
        <ErrorBanner error={formError} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-1">
            <label className="field-label" htmlFor="app-package">
              packageName（Android 包名）
            </label>
            <input
              id="app-package"
              className="field-input font-mono"
              value={form.packageName}
              onChange={(event) => setForm({ ...form, packageName: event.target.value })}
              placeholder="com.example.video"
              required
            />
          </div>
          <div>
            <label className="field-label" htmlFor="app-display-name">
              displayName
            </label>
            <input
              id="app-display-name"
              className="field-input"
              value={form.displayName}
              onChange={(event) => setForm({ ...form, displayName: event.target.value })}
              placeholder="示例视频"
              required
            />
          </div>
          <div>
            <label className="field-label" htmlFor="app-sort-order">
              sortOrder（整数，升序）
            </label>
            <input
              id="app-sort-order"
              className="field-input"
              value={form.sortOrder}
              onChange={(event) => setForm({ ...form, sortOrder: event.target.value })}
              placeholder="0"
            />
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex items-center gap-2 pb-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(event) => setForm({ ...form, enabled: event.target.checked })}
              />
              enabled（启用）
            </label>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "保存中…" : editingId ? "保存修改" : "新增"}
            </button>
          </div>
        </div>
      </form>

      {loading && !data ? (
        <Loading />
      ) : data && data.items.length === 0 ? (
        <EmptyState>还没有内置受管应用。</EmptyState>
      ) : data ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>排序</th>
                <th>packageName</th>
                <th>displayName</th>
                <th>启用</th>
                <th>更新时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((app) => (
                <tr key={app.id}>
                  <td className="whitespace-nowrap font-mono text-xs">{app.sortOrder}</td>
                  <td className="whitespace-nowrap font-mono text-xs">{app.packageName}</td>
                  <td className="whitespace-nowrap font-medium">{app.displayName}</td>
                  <td>{app.enabled ? <Badge tone="leaf">启用</Badge> : <Badge>停用</Badge>}</td>
                  <td className="whitespace-nowrap text-xs text-muted">
                    {formatDateTime(app.updatedAt)}
                  </td>
                  <td className="whitespace-nowrap">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        className="btn-link text-sm"
                        onClick={() => startEdit(app)}
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        className="btn-link text-sm text-danger"
                        disabled={deletingId === app.id}
                        onClick={() => handleDelete(app)}
                      >
                        {deletingId === app.id ? "删除中…" : "删除"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
