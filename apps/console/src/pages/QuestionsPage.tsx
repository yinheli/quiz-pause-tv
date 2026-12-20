import type { AdminQuestionListResponse } from "@quiz-pause/shared";
import { useEffect, useState } from "react";
import { adminApi } from "../api";
import { AppLink } from "../components/AppLink";
import { EmptyState, ErrorBanner, Loading, Notice, Pagination } from "../components/ui";
import { buildPath, navigate, useLocation } from "../router";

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
    if (!window.confirm(`确定删除题目 ${id}？删除后无法恢复。`)) return;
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink">题库管理</h1>
          <p className="mt-1 text-sm text-muted">
            维护年龄档、难度、题面、选项、解释与插画/音频引用；变更后立即用于取题与判分。
          </p>
        </div>
        <AppLink to="/questions/new" className="btn btn-primary">
          新增题目
        </AppLink>
      </div>

      {saved ? <Notice>已保存题目 {saved}</Notice> : null}
      <ErrorBanner error={error} onRetry={() => setReloadKey((value) => value + 1)} />

      <div className="card flex flex-wrap items-end gap-4 p-4">
        <div className="w-full sm:w-44">
          <label className="field-label" htmlFor="filter-tier">
            年龄档
          </label>
          <select
            id="filter-tier"
            className="field-input"
            value={tier}
            onChange={(event) => updateFilter({ tier: event.target.value })}
          >
            <option value="">全部</option>
            <option value="3-5">3–5 岁</option>
            <option value="6-8">6–8 岁</option>
            <option value="9-10">9–10 岁</option>
          </select>
        </div>
        <div className="w-full sm:w-44">
          <label className="field-label" htmlFor="filter-level">
            难度
          </label>
          <select
            id="filter-level"
            className="field-input"
            value={level}
            onChange={(event) => updateFilter({ level: event.target.value })}
          >
            <option value="">全部</option>
            <option value="normal">normal</option>
            <option value="easy">easy</option>
          </select>
        </div>
        <div className="pb-1 text-sm text-muted">
          当前筛选：{tier || "全部年龄档"} · {level || "全部难度"}
        </div>
      </div>

      {loading && !data ? (
        <Loading />
      ) : data && data.items.length === 0 ? (
        <EmptyState>没有符合条件的题目。</EmptyState>
      ) : data ? (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>年龄档</th>
                  <th>难度</th>
                  <th>题型</th>
                  <th>题面</th>
                  <th>选项 / 正确答案</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((question) => {
                  const correct = question.options.find((option) => option.correct);
                  return (
                    <tr key={question.id}>
                      <td className="whitespace-nowrap font-mono text-xs">{question.id}</td>
                      <td className="whitespace-nowrap">{question.tier}</td>
                      <td className="whitespace-nowrap">
                        <span className="badge badge-neutral">{question.level}</span>
                      </td>
                      <td className="whitespace-nowrap font-mono text-xs">
                        {question.optionStyle}
                      </td>
                      <td className="min-w-64 max-w-96">{question.prompt}</td>
                      <td className="min-w-44">
                        <div>{question.options.length} 个选项</div>
                        <div className="mt-1 text-xs text-muted">
                          正确：
                          {correct
                            ? `${correct.label}（#${question.options.indexOf(correct)}）`
                            : "—"}
                        </div>
                      </td>
                      <td className="whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <AppLink
                            to={`/questions/${encodeURIComponent(question.id)}/edit`}
                            className="btn-link text-sm"
                          >
                            编辑
                          </AppLink>
                          <button
                            type="button"
                            className="btn-link text-sm text-danger"
                            disabled={deletingId === question.id}
                            onClick={() => handleDelete(question.id)}
                          >
                            {deletingId === question.id ? "删除中…" : "删除"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            onChange={(nextPage) => updateFilter({ page: nextPage })}
          />
        </>
      ) : null}
    </div>
  );
}
