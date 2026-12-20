# @quiz-pause/quiz-bank

样例题库与题目 schema：把 `local/design/prototype/questions.js` 的 25 道样例题转为正式
schema，附带原创 SVG 占位图标资产。

## 数据 schema

- `id`：稳定字符串 ID，格式 `^[a-z0-9][a-z0-9-]*$`（如 `q35-1`）
- `tier`：年龄档 `3-5` / `6-8` / `9-10`
- `level`：`normal` / `easy`
- `prompt`：题面
- `optionStyle`：`icons` / `numeric` / `text`
  - 原型中的 `labeled`（文字 + 图形选项，用于 6–8 岁）统一映射为 `text`，选项级 `icon`
    仍保留，由渲染端按 `option.icon` 决定是否显示图形。
- `options[]`：`{ label, icon?, correct }`；每题 2–4 个选项（按年龄档有更细约束：
  3–5 岁 2–3 个、6–8 岁 3 个、9–10 岁 3–4 个），恰好一个 `correct: true`；
  `optionStyle: "icons"` 时每个选项都必须有 `icon`。
- `explain`：答错后的短解释
- `visual?`：
  - `{ type: "items", icon, count }`：单个图标重复 `count` 次（1–10）
  - `{ type: "groups", icon, groups }`：按 `groups` 数量分组展示（合计不超过 10）
- `audio?`：`{ prompt?: string; explain?: string }`，预录语音资源相对路径；缺省时客户端不显示
  「再听一遍 / 听题」按钮。样例 25 题当前均未提供音频文件，字段留空。

## 样例题库

- 共 25 题：`3-5` 9 题、`6-8` 8 题、`9-10` 8 题；每档均含 `normal` 与 `easy` 难度。
- 图标资产位于 `assets/icons/<key>.svg`（`viewBox="0 0 64 64"`，独立 SVG，带 `xmlns`）。
  键名与题目 `options[].icon`、`visual.icon` 完全一致；共 13 个：
  `circleRed`、`circleBlue`、`squareYellow`、`triangleGreen`、`starYellow`、`sun`、`moon`、
  `apple`、`carrot`、`balloon`、`fish`、`bird`、`elephant`。
- `QUESTION_ICON_KEYS` 是图标键的单一来源；`src/check.ts` 会校验目录内 SVG 与键集合完全一致、
  文件为独立 SVG 文档，并校验全部题目。

## 导出

- `QUESTIONS`：25 道样例题（只读）；`QUESTIONS_BY_ID`、`getQuestionById(id)`、
  `questionsForTier(tier, level?)`、`correctOption(question)`、`voiceForQuestion(question)`、
  `explainVoiceForQuestion(question)`。
- `validateQuestion(question, { iconKeys? })`：单题校验，返回 `{ ok, errors }`。
- `validateQuestionBank(questions, { iconKeys?, expectedTierCounts? })`：整库校验（分档数量、
  ID 唯一、正确答案唯一、选项数量、图标齐全、难度覆盖等），返回 `{ ok, errors }`。
- `QUESTION_ICON_KEYS`、`EXPECTED_TIER_COUNTS`、`TIER_OPTION_COUNTS` 及 schema 类型。

## 校验命令

```bash
cd packages/quiz-bank
bun run check   # tsc --noEmit && bun run src/check.ts
```

`src/check.ts` 会输出分档统计并校验 SVG 资产；任何错误以非零退出。
