import type {
  AgeTier,
  CreateQuestionRequest,
  OptionStyle,
  QuestionLevel,
  QuizQuestionAdminDto,
  UpdateQuestionRequest,
} from "@quiz-pause/shared";
import { type FormEvent, useEffect, useState } from "react";
import { adminApi } from "../api";
import { AppLink } from "../components/AppLink";
import { ErrorBanner, Loading } from "../components/ui";
import { navigate } from "../router";

const TIERS: Array<{ value: AgeTier; label: string; optionsHint: string }> = [
  { value: "3-5", label: "3–5 岁", optionsHint: "2–3 个选项" },
  { value: "6-8", label: "6–8 岁", optionsHint: "3 个选项" },
  { value: "9-10", label: "9–10 岁", optionsHint: "3–4 个选项" },
];

const ICON_KEYS = [
  "circleRed",
  "circleBlue",
  "squareYellow",
  "triangleGreen",
  "starYellow",
  "sun",
  "moon",
  "apple",
  "carrot",
  "balloon",
  "fish",
  "bird",
  "elephant",
];

interface OptionDraft {
  key: string;
  label: string;
  icon: string;
  correct: boolean;
}

interface QuestionDraft {
  id: string;
  tier: AgeTier;
  level: QuestionLevel;
  optionStyle: OptionStyle;
  prompt: string;
  explain: string;
  options: OptionDraft[];
  visualType: "none" | "items" | "groups";
  visualIcon: string;
  visualCount: string;
  visualGroups: string;
  audioPrompt: string;
  audioExplain: string;
}

function emptyDraft(): QuestionDraft {
  return {
    id: "",
    tier: "3-5",
    level: "normal",
    optionStyle: "icons",
    prompt: "",
    explain: "",
    options: [
      { key: crypto.randomUUID(), label: "", icon: "", correct: true },
      { key: crypto.randomUUID(), label: "", icon: "", correct: false },
      { key: crypto.randomUUID(), label: "", icon: "", correct: false },
    ],
    visualType: "none",
    visualIcon: "",
    visualCount: "",
    visualGroups: "",
    audioPrompt: "",
    audioExplain: "",
  };
}

function draftFromQuestion(question: QuizQuestionAdminDto): QuestionDraft {
  const visual = question.visual;
  return {
    id: question.id,
    tier: question.tier,
    level: question.level,
    optionStyle: question.optionStyle,
    prompt: question.prompt,
    explain: question.explain,
    options: question.options.map((option) => ({
      key: crypto.randomUUID(),
      label: option.label,
      icon: option.icon ?? "",
      correct: option.correct,
    })),
    visualType: visual ? visual.type : "none",
    visualIcon: visual ? visual.icon : "",
    visualCount: visual?.type === "items" ? String(visual.count) : "",
    visualGroups: visual?.type === "groups" ? visual.groups.join(", ") : "",
    audioPrompt: question.audio?.prompt ?? "",
    audioExplain: question.audio?.explain ?? "",
  };
}

function buildPayload(draft: QuestionDraft): CreateQuestionRequest {
  const visual =
    draft.visualType === "items"
      ? {
          type: "items" as const,
          icon: draft.visualIcon.trim(),
          count: Number.parseInt(draft.visualCount, 10) || 0,
        }
      : draft.visualType === "groups"
        ? {
            type: "groups" as const,
            icon: draft.visualIcon.trim(),
            groups: draft.visualGroups
              .split(/[\s,，]+/)
              .filter((part) => part.length > 0)
              .map((part) => Number.parseInt(part, 10) || 0),
          }
        : undefined;

  const audioPrompt = draft.audioPrompt.trim();
  const audioExplain = draft.audioExplain.trim();
  const audio =
    audioPrompt || audioExplain
      ? {
          ...(audioPrompt ? { prompt: audioPrompt } : {}),
          ...(audioExplain ? { explain: audioExplain } : {}),
        }
      : undefined;

  return {
    id: draft.id.trim(),
    tier: draft.tier,
    level: draft.level,
    optionStyle: draft.optionStyle,
    prompt: draft.prompt.trim(),
    explain: draft.explain.trim(),
    options: draft.options.map((option) => ({
      label: option.label.trim(),
      ...(option.icon.trim() ? { icon: option.icon.trim() } : {}),
      correct: option.correct,
    })),
    ...(visual ? { visual } : {}),
    ...(audio ? { audio } : {}),
  };
}

export function QuestionEditPage({ questionId }: { questionId: string | null }) {
  const [draft, setDraft] = useState<QuestionDraft>(() => emptyDraft());
  const [loading, setLoading] = useState(questionId !== null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!questionId) {
      setDraft(emptyDraft());
      setLoading(false);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    adminApi
      .getQuestion(questionId)
      .then((response) => {
        if (!cancelled) setDraft(draftFromQuestion(response.question));
      })
      .catch((caught) => {
        if (!cancelled) setLoadError(caught);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [questionId]);

  function updateOption(index: number, patch: Partial<OptionDraft>) {
    setDraft((previous) => ({
      ...previous,
      options: previous.options.map((option, optionIndex) =>
        optionIndex === index ? { ...option, ...patch } : option,
      ),
    }));
  }

  function selectCorrect(index: number) {
    setDraft((previous) => ({
      ...previous,
      options: previous.options.map((option, optionIndex) => ({
        ...option,
        correct: optionIndex === index,
      })),
    }));
  }

  function addOption() {
    setDraft((previous) => {
      if (previous.options.length >= 4) return previous;
      return {
        ...previous,
        options: [
          ...previous.options,
          { key: crypto.randomUUID(), label: "", icon: "", correct: false },
        ],
      };
    });
  }

  function removeOption(index: number) {
    setDraft((previous) => {
      if (previous.options.length <= 2) return previous;
      const options = previous.options.filter((_, optionIndex) => optionIndex !== index);
      if (!options.some((option) => option.correct) && options[0]) {
        options[0] = { ...options[0], correct: true };
      }
      return { ...previous, options };
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setSaveError(null);
    try {
      const payload = buildPayload(draft);
      if (questionId) {
        const { id: _ignored, ...updateBody } = payload;
        const update: UpdateQuestionRequest = updateBody;
        await adminApi.updateQuestion(questionId, update);
        navigate(`/questions?saved=${encodeURIComponent(questionId)}`);
      } else {
        const response = await adminApi.createQuestion(payload);
        navigate(`/questions?saved=${encodeURIComponent(response.question.id)}`);
      }
    } catch (caught) {
      setSaveError(caught);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Loading label="正在读取题目…" />;
  if (loadError) {
    return (
      <div className="space-y-4">
        <ErrorBanner error={loadError} />
        <AppLink to="/questions" className="btn btn-secondary">
          返回题库列表
        </AppLink>
      </div>
    );
  }

  const tierHint = TIERS.find((item) => item.value === draft.tier)?.optionsHint ?? "2–4 个选项";

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {questionId ? `编辑题目 ${questionId}` : "新增题目"}
          </h1>
          <p className="mt-1 text-sm text-muted">
            字段与题库 schema 一致；保存时由服务端校验图标键、选项数量与唯一正确答案。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <AppLink to="/questions" className="btn btn-secondary">
            取消
          </AppLink>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? "保存中…" : "保存题目"}
          </button>
        </div>
      </div>

      <ErrorBanner error={saveError} />

      <section className="card space-y-4 p-5">
        <h2 className="text-base font-bold">基础信息</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="field-label" htmlFor="question-id">
              题目 ID
            </label>
            <input
              id="question-id"
              className="field-input font-mono"
              value={draft.id}
              onChange={(event) => setDraft({ ...draft, id: event.target.value })}
              placeholder="q35-1"
              disabled={questionId !== null}
              pattern="[a-z0-9][a-z0-9-]*"
              required
            />
            <p className="mt-1 text-xs text-muted">小写字母、数字与连字符；编辑时不可修改。</p>
          </div>
          <div>
            <label className="field-label" htmlFor="question-tier">
              年龄档
            </label>
            <select
              id="question-tier"
              className="field-input"
              value={draft.tier}
              onChange={(event) => setDraft({ ...draft, tier: event.target.value as AgeTier })}
            >
              {TIERS.map((tier) => (
                <option key={tier.value} value={tier.value}>
                  {tier.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted">当前年龄档要求：{tierHint}</p>
          </div>
          <div>
            <label className="field-label" htmlFor="question-level">
              难度
            </label>
            <select
              id="question-level"
              className="field-input"
              value={draft.level}
              onChange={(event) =>
                setDraft({ ...draft, level: event.target.value as QuestionLevel })
              }
            >
              <option value="normal">normal</option>
              <option value="easy">easy</option>
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="question-style">
              选项样式 optionStyle
            </label>
            <select
              id="question-style"
              className="field-input"
              value={draft.optionStyle}
              onChange={(event) =>
                setDraft({ ...draft, optionStyle: event.target.value as OptionStyle })
              }
            >
              <option value="icons">icons（每个选项必须有图标）</option>
              <option value="numeric">numeric</option>
              <option value="text">text</option>
            </select>
          </div>
        </div>

        <div>
          <label className="field-label" htmlFor="question-prompt">
            题面 prompt
          </label>
          <textarea
            id="question-prompt"
            className="field-input"
            rows={2}
            value={draft.prompt}
            onChange={(event) => setDraft({ ...draft, prompt: event.target.value })}
            required
          />
        </div>
        <div>
          <label className="field-label" htmlFor="question-explain">
            解释 explain（答错或答对后展示的短解释）
          </label>
          <textarea
            id="question-explain"
            className="field-input"
            rows={2}
            value={draft.explain}
            onChange={(event) => setDraft({ ...draft, explain: event.target.value })}
            required
          />
        </div>
      </section>

      <section className="card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold">选项与正确答案</h2>
            <p className="mt-1 text-xs text-muted">
              恰好一个正确答案；icons 样式下每个选项都需要 icon。内置图标键：
              {ICON_KEYS.join("、")}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={addOption}
            disabled={draft.options.length >= 4}
          >
            添加选项
          </button>
        </div>
        <datalist id="question-icon-keys">
          {ICON_KEYS.map((key) => (
            <option key={key} value={key} />
          ))}
        </datalist>

        <div className="space-y-3">
          {draft.options.map((option, index) => (
            <div
              key={option.key}
              className="grid gap-3 rounded-lg border border-line bg-paper p-3 sm:grid-cols-[auto_minmax(0,1.2fr)_minmax(0,0.8fr)_auto] sm:items-end"
            >
              <label className="flex items-center gap-2 pb-2 text-sm font-medium">
                <input
                  type="radio"
                  name="correct-option"
                  checked={option.correct}
                  onChange={() => selectCorrect(index)}
                />
                正确答案
              </label>
              <div>
                <label className="field-label" htmlFor={`option-label-${index}`}>
                  选项文字 #{index}
                </label>
                <input
                  id={`option-label-${index}`}
                  className="field-input"
                  value={option.label}
                  onChange={(event) => updateOption(index, { label: event.target.value })}
                  required
                />
              </div>
              <div>
                <label className="field-label" htmlFor={`option-icon-${index}`}>
                  图标键 icon（可选）
                </label>
                <input
                  id={`option-icon-${index}`}
                  className="field-input font-mono"
                  list="question-icon-keys"
                  value={option.icon}
                  onChange={(event) => updateOption(index, { icon: event.target.value })}
                  placeholder="circleRed"
                />
              </div>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => removeOption(index)}
                disabled={draft.options.length <= 2}
              >
                移除
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="text-base font-bold">插画 visual（可选）</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="field-label" htmlFor="visual-type">
              类型
            </label>
            <select
              id="visual-type"
              className="field-input"
              value={draft.visualType}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  visualType: event.target.value as QuestionDraft["visualType"],
                })
              }
            >
              <option value="none">不设置</option>
              <option value="items">items（单个图标重复 count 次）</option>
              <option value="groups">groups（按组展示）</option>
            </select>
          </div>
          {draft.visualType !== "none" ? (
            <>
              <div>
                <label className="field-label" htmlFor="visual-icon">
                  图标键 visual.icon
                </label>
                <input
                  id="visual-icon"
                  className="field-input font-mono"
                  list="question-icon-keys"
                  value={draft.visualIcon}
                  onChange={(event) => setDraft({ ...draft, visualIcon: event.target.value })}
                  placeholder="apple"
                />
              </div>
              {draft.visualType === "items" ? (
                <div>
                  <label className="field-label" htmlFor="visual-count">
                    数量 count（1–10）
                  </label>
                  <input
                    id="visual-count"
                    type="number"
                    min={1}
                    max={10}
                    className="field-input"
                    value={draft.visualCount}
                    onChange={(event) => setDraft({ ...draft, visualCount: event.target.value })}
                  />
                </div>
              ) : (
                <div>
                  <label className="field-label" htmlFor="visual-groups">
                    分组 groups（逗号或空格分隔，如 2, 3）
                  </label>
                  <input
                    id="visual-groups"
                    className="field-input"
                    value={draft.visualGroups}
                    onChange={(event) => setDraft({ ...draft, visualGroups: event.target.value })}
                    placeholder="2, 3"
                  />
                </div>
              )}
            </>
          ) : null}
        </div>
      </section>

      <section className="card space-y-4 p-5">
        <div>
          <h2 className="text-base font-bold">音频引用 audio（可选）</h2>
          <p className="mt-1 text-xs text-muted">
            填写相对资源路径；留空时客户端不显示“再听一遍 / 听题”按钮。
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="field-label" htmlFor="audio-prompt">
              读题音频 audio.prompt
            </label>
            <input
              id="audio-prompt"
              className="field-input font-mono"
              value={draft.audioPrompt}
              onChange={(event) => setDraft({ ...draft, audioPrompt: event.target.value })}
              placeholder="audio/q35-1-prompt.mp3"
            />
          </div>
          <div>
            <label className="field-label" htmlFor="audio-explain">
              解释音频 audio.explain
            </label>
            <input
              id="audio-explain"
              className="field-input font-mono"
              value={draft.audioExplain}
              onChange={(event) => setDraft({ ...draft, audioExplain: event.target.value })}
              placeholder="audio/q35-1-explain.mp3"
            />
          </div>
        </div>
      </section>

      <div className="flex justify-end gap-2">
        <AppLink to="/questions" className="btn btn-secondary">
          取消
        </AppLink>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? "保存中…" : "保存题目"}
        </button>
      </div>
    </form>
  );
}
