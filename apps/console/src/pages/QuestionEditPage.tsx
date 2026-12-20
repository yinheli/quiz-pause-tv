import type {
  AgeTier,
  CreateQuestionRequest,
  OptionStyle,
  QuestionLevel,
  QuizQuestionAdminDto,
  UpdateQuestionRequest,
} from "@quiz-pause/shared";
import { ArrowLeftIcon, PlusIcon, SaveIcon, Trash2Icon, XIcon } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";

import { adminApi } from "@/api";
import { AppLink } from "@/components/AppLink";
import { ErrorBanner, Loading } from "@/components/ui";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { navigate } from "@/router";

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
      <div className="flex flex-col gap-4">
        <ErrorBanner error={loadError} />
        <AppLink to="/questions" className={buttonVariants({ variant: "outline" })}>
          <ArrowLeftIcon data-icon="inline-start" />
          返回题库列表
        </AppLink>
      </div>
    );
  }

  const tierHint = TIERS.find((item) => item.value === draft.tier)?.optionsHint ?? "2–4 个选项";
  const correctIndex = draft.options.findIndex((option) => option.correct);

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">
            {questionId ? `编辑题目 ${questionId}` : "新增题目"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            字段与题库 schema 一致；保存时由服务端校验图标键、选项数量与唯一正确答案。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <AppLink to="/questions" className={buttonVariants({ variant: "outline" })}>
            <XIcon data-icon="inline-start" />
            取消
          </AppLink>
          <Button type="submit" disabled={saving}>
            <SaveIcon data-icon="inline-start" />
            {saving ? "保存中…" : "保存题目"}
          </Button>
        </div>
      </div>

      <ErrorBanner error={saveError} />

      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            基础信息
          </CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup className="gap-4">
            <FieldGroup className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field data-disabled={questionId !== null}>
                <FieldLabel htmlFor="question-id">题目 ID</FieldLabel>
                <div className="font-mono">
                  <Input
                    id="question-id"
                    value={draft.id}
                    onChange={(event) => setDraft({ ...draft, id: event.target.value })}
                    placeholder="q35-1"
                    disabled={questionId !== null}
                    pattern="[a-z0-9][a-z0-9-]*"
                    required
                  />
                </div>
                <FieldDescription>小写字母、数字与连字符；编辑时不可修改。</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="question-tier">年龄档</FieldLabel>
                <Select
                  value={draft.tier}
                  onValueChange={(value) => setDraft({ ...draft, tier: value as AgeTier })}
                >
                  <SelectTrigger id="question-tier" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {TIERS.map((tier) => (
                        <SelectItem key={tier.value} value={tier.value}>
                          {tier.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <FieldDescription>当前年龄档要求：{tierHint}</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="question-level">难度</FieldLabel>
                <Select
                  value={draft.level}
                  onValueChange={(value) => setDraft({ ...draft, level: value as QuestionLevel })}
                >
                  <SelectTrigger id="question-level" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="normal">normal</SelectItem>
                      <SelectItem value="easy">easy</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="question-style">选项样式 optionStyle</FieldLabel>
                <Select
                  value={draft.optionStyle}
                  onValueChange={(value) =>
                    setDraft({ ...draft, optionStyle: value as OptionStyle })
                  }
                >
                  <SelectTrigger id="question-style" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="icons">icons（每个选项必须有图标）</SelectItem>
                      <SelectItem value="numeric">numeric</SelectItem>
                      <SelectItem value="text">text</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>

            <Field>
              <FieldLabel htmlFor="question-prompt">题面 prompt</FieldLabel>
              <Textarea
                id="question-prompt"
                rows={2}
                value={draft.prompt}
                onChange={(event) => setDraft({ ...draft, prompt: event.target.value })}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="question-explain">
                解释 explain（答错或答对后展示的短解释）
              </FieldLabel>
              <Textarea
                id="question-explain"
                rows={2}
                value={draft.explain}
                onChange={(event) => setDraft({ ...draft, explain: event.target.value })}
                required
              />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle id="options-title" role="heading" aria-level={2}>
            选项与正确答案
          </CardTitle>
          <CardDescription>
            恰好一个正确答案；icons 样式下每个选项都需要 icon。内置图标键：
            {ICON_KEYS.join("、")}
          </CardDescription>
          <CardAction>
            <Button
              type="button"
              variant="outline"
              onClick={addOption}
              disabled={draft.options.length >= 4}
            >
              <PlusIcon data-icon="inline-start" />
              添加选项
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <datalist id="question-icon-keys">
            {ICON_KEYS.map((key) => (
              <option key={key} value={key} />
            ))}
          </datalist>

          <RadioGroup
            aria-labelledby="options-title"
            value={String(correctIndex)}
            onValueChange={(value) => selectCorrect(Number(value))}
            className="gap-3"
          >
            {draft.options.map((option, index) => (
              <div key={option.key} className="rounded-lg border border-border bg-background p-3">
                <FieldGroup className="grid gap-3 sm:grid-cols-[auto_minmax(0,1.2fr)_minmax(0,0.8fr)_auto] sm:items-end">
                  <Field orientation="horizontal" className="w-auto items-center gap-2">
                    <RadioGroupItem value={String(index)} id={`option-correct-${index}`} />
                    <FieldLabel htmlFor={`option-correct-${index}`}>正确答案</FieldLabel>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`option-label-${index}`}>选项文字 #{index}</FieldLabel>
                    <Input
                      id={`option-label-${index}`}
                      value={option.label}
                      onChange={(event) => updateOption(index, { label: event.target.value })}
                      required
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`option-icon-${index}`}>图标键 icon（可选）</FieldLabel>
                    <div className="font-mono">
                      <Input
                        id={`option-icon-${index}`}
                        list="question-icon-keys"
                        value={option.icon}
                        onChange={(event) => updateOption(index, { icon: event.target.value })}
                        placeholder="circleRed"
                      />
                    </div>
                  </Field>
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => removeOption(index)}
                    disabled={draft.options.length <= 2}
                  >
                    <Trash2Icon data-icon="inline-start" />
                    移除
                  </Button>
                </FieldGroup>
              </div>
            ))}
          </RadioGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            插画 visual（可选）
          </CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup className="grid gap-4 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="visual-type">类型</FieldLabel>
              <Select
                value={draft.visualType}
                onValueChange={(value) =>
                  setDraft({
                    ...draft,
                    visualType: value as QuestionDraft["visualType"],
                  })
                }
              >
                <SelectTrigger id="visual-type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="none">不设置</SelectItem>
                    <SelectItem value="items">items（单个图标重复 count 次）</SelectItem>
                    <SelectItem value="groups">groups（按组展示）</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            {draft.visualType !== "none" ? (
              <>
                <Field>
                  <FieldLabel htmlFor="visual-icon">图标键 visual.icon</FieldLabel>
                  <div className="font-mono">
                    <Input
                      id="visual-icon"
                      list="question-icon-keys"
                      value={draft.visualIcon}
                      onChange={(event) => setDraft({ ...draft, visualIcon: event.target.value })}
                      placeholder="apple"
                    />
                  </div>
                </Field>
                {draft.visualType === "items" ? (
                  <Field>
                    <FieldLabel htmlFor="visual-count">数量 count（1–10）</FieldLabel>
                    <Input
                      id="visual-count"
                      type="number"
                      min={1}
                      max={10}
                      value={draft.visualCount}
                      onChange={(event) => setDraft({ ...draft, visualCount: event.target.value })}
                    />
                  </Field>
                ) : (
                  <Field>
                    <FieldLabel htmlFor="visual-groups">
                      分组 groups（逗号或空格分隔，如 2, 3）
                    </FieldLabel>
                    <Input
                      id="visual-groups"
                      value={draft.visualGroups}
                      onChange={(event) => setDraft({ ...draft, visualGroups: event.target.value })}
                      placeholder="2, 3"
                    />
                  </Field>
                )}
              </>
            ) : null}
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            音频引用 audio（可选）
          </CardTitle>
          <CardDescription>
            填写相对资源路径；留空时客户端不显示“再听一遍 / 听题”按钮。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="audio-prompt">读题音频 audio.prompt</FieldLabel>
              <div className="font-mono">
                <Input
                  id="audio-prompt"
                  value={draft.audioPrompt}
                  onChange={(event) => setDraft({ ...draft, audioPrompt: event.target.value })}
                  placeholder="audio/q35-1-prompt.mp3"
                />
              </div>
            </Field>
            <Field>
              <FieldLabel htmlFor="audio-explain">解释音频 audio.explain</FieldLabel>
              <div className="font-mono">
                <Input
                  id="audio-explain"
                  value={draft.audioExplain}
                  onChange={(event) => setDraft({ ...draft, audioExplain: event.target.value })}
                  placeholder="audio/q35-1-explain.mp3"
                />
              </div>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <AppLink to="/questions" className={buttonVariants({ variant: "outline" })}>
          <XIcon data-icon="inline-start" />
          取消
        </AppLink>
        <Button type="submit" disabled={saving}>
          <SaveIcon data-icon="inline-start" />
          {saving ? "保存中…" : "保存题目"}
        </Button>
      </div>
    </form>
  );
}
