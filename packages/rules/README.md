# @quiz-pause/rules

纯 TypeScript 规则引擎参考实现与 JSON 一致性测试向量。它是 `local/design/prototype/engine.js`
的生产化移植（按 `local/docs/prd.md` 5.1–5.5 与 `docs/product-defaults.md` 口径），供 TV 端
Kotlin 引擎逐条回放同一套向量，避免两端规则漂移。

- 不依赖系统时钟：所有时间由 `createState({ clockMs })`、`advance()`、`resetDay(state, clockMs)`
  注入并推进；代码中不调用 `Date.now()`。
- 不读写存储、不访问网络、不依赖 UI。
- 规则参数与账本单位均为分钟；内部时钟单位为毫秒（`MINUTE_MS = 60000`）。

## 导出 API（`src/index.ts`）

### 常量

| 名称 | 说明 |
|---|---|
| `FACTORY_RULES` | 出厂默认规则 `{ D:20, S:10, B:10, H:30, R:10, T:5 }`（来自 `@quiz-pause/shared`） |
| `RANGES` | 各参数 `[min, max]` 范围（分钟），步进固定 5 |
| `EPS` | 浮点比较容差 `1e-6` |
| `MINUTE_MS` | 每分钟毫秒数 `60000` |
| `STEP_MIN` | 默认模拟步长 `1/60` 分钟（1 秒） |
| `MAX_ADVANCE_STEPS` | 单次 `advance` 最大步数保护 `200000` |

### 状态与账本

- `createState(options?: { clockMs?: number; mode?: "challenge" | "gentle"; rules?: Partial<RuleParams>; configEpoch?: number })`
  - 初始化账本与状态；`clockMs` 省略时为 `0`（仍为注入值，不是系统时钟）。
  - 状态字段：`clockMs`、`mode`、`rules`、`configEpoch`、`watchedMin`（孩子已看）、`continuousMin`
    （连续观看）、`parentMin`（家长授权时长）、`k`（挑战模式已答对奖励次数）、`locked`、
    `lockReason`（`"hardcap" | "bypass" | null`）、`gateOpen`、`gateSuspended`、`restActive`、
    `restEndsAt`、`wrongStreak`、`awaySince`、`bypass`、`snapshot`、`unlockLogs`、`stats`、
    `nextUnlockId`。
- `maxAllowedMinutes(state)`：挑战模式 `min(D + k*B, H)`，温馨模式 `H`。
- `remainingMinutes(state)`：`max(0, allowed - watchedMin)`。
- `isQuotaExhausted(state)`：已看达到 `H` 或当前允许时长（带 `EPS`）。
- `stateView(state)`：生成可序列化/比较的状态快照（数值按 `1e-6` 取整）。
- `clone(value)`：JSON 深拷贝；`clean(value)`：按 1e-6 取整；`createStats()`：空统计。

### 时间推进与交互

- `advance(state, minutes, { watching?: boolean; step?: number }): EngineEvent[]`
  - 以 `step`（默认 1 秒）推进 `minutes`；达到边界立即返回。事件类型：`gate-open`、`lock`、
    `rest-start`、`rest-end`、`bypass-expired`。
  - `watching` 为 `false` 时只推进时间：休息/授权倒计时照常走，不累计观看、不新增时长。
  - 授权到期优先于休息到期；休息/授权结束会截断并推进到精确的时间点。
- `answerWrong(state)`：仅挑战模式且门禁打开时有效；累计作答与连续答错，`wrongStreak >= 2`
  时返回 `easyNext: true`。不扣时间、不惩罚。
- `answerCorrect(state)`：仅挑战模式且门禁打开时有效；`k+1`、连续计时归零、关闭门禁，返回
  `{ gain, truncated, remaining, allowed }`；`truncated = gain < B`（含 `D = H` 时 `gain = 0`）。
- `chooseRest(state)`：门禁打开时挂起门禁（`gateSuspended = true`），`wrongStreak` 归零。
- `leaveVideo(state)`：离开受管视频；门禁挂起、记录 `awaySince`；授权期间仅记录离开时间。
- `enterVideo(state)`：重新进入视频；恢复挂起的门禁（不重复触发计数）、授权中清除 `awaySince`、
  离开超过 10 分钟归零连续观看；已锁定时返回 `locked` 事件。离开 ≤ 10 分钟续接连续观看。
- `lockState(state, reason = "hardcap")`：进入锁定；同一锁定状态重复调用不重复计 `lockEvents`。

### 家长授权（临时解除）

- `activateBypass(state, minutes, { initiator?: string })`：无活动授权时创建记录并保存快照、
  取消当前休息、屏蔽所有限制；已有活动授权时按延长处理（累加同一记录）。返回
  `{ log, extended, endsAt }`。
- `endBypass(state)`：提前结束授权；按当前额度复查（耗尽则 `lock("bypass")`，否则恢复快照
  中的门禁/观看状态），返回 `{ type: "bypass-ended", locked }` 或 `null`。
- 授权到期由 `advance` 在 `clockMs >= endsAt` 时自动处理，事件 `bypass-expired`；授权期间
  `parentMin` 独立累计，孩子 `watchedMin`/`continuousMin`/`k` 冻结；`lock` 原因记为 `bypass`。

### 规则校验与重新判定

- `validateRules(rules): { ok, errors, warnings }`：复用 `@quiz-pause/shared`。校验六个字段的
  范围（`D 5–120`、`S 5–60`、`B 5–60`、`H 10–180`、`R 5–60`、`T 5–60`）、5 分钟步进、
  `S ≤ D ≤ H`；`D = H`、`R >= H` 仅警告不阻断。
- `reevaluate(state, { inVideo?: boolean }): EngineEvent[]`：规则/模式变更后重新判定：
  - 锁定且新规则下仍有额度 → 解除锁定并把 `continuousMin` 归零（A4），事件 `unlocked-by-rules`；
  - 温馨模式关闭挑战门禁（`gate-closed`），达到 `H` 立即锁定；
  - 挑战模式达到 `H` 锁定；否则超过允许时长或连续观看达到 `S` 时，在视频内立即弹题
    （`gate-open`），不在视频内标记待弹题（`gate-pending`）；
  - 授权期间不做重新判定（授权结束时复查）。
  - 跨模式字段共享 `H`（A5 方案 a）：切换模式不会额外清空连续观看计时。
- `applyConfig(state, { epoch, mode?, rules? }, { inVideo?: boolean }): ApplyConfigResult`：
  带 `configEpoch` 单调语义的配置更新：新 `epoch` 生效并重新判定；相同 `epoch` 同配置
  返回 `duplicate`、不同配置返回 `conflict`；较小 `epoch` 返回 `stale`；非法规则返回
  `invalid` 且不修改状态。结果含 `applied`、`epoch`、`events`、`validation`、`reason`。
- `resetDay(state, clockMs?)`：次日重置清空孩子账本、统计、连续计时、门禁、锁定与解除记录；
  保留 `rules`、`mode`、`configEpoch` 和 `nextUnlockId`。若授权仍在进行，则保留授权并按
  新一天从零记录孩子账本与 `parentMin`（授权继续到自身结束）。

## 事件类型

`EngineEvent`：`gate-open`、`lock`（带 `reason`）、`rest-start`（带 `watchedMin`、
`continuousMin`、`minutesLabel`、`restMinutes`）、`rest-end`、`bypass-expired`、`locked`、
`unlocked-by-rules`、`gate-closed`、`gate-pending`、`gate-suspended`、`bypass-ended`（带
`locked`）、`left-video`。

## 一致性测试向量

`vectors/*.json` 按场景分为四组：`challenge.json`、`gentle.json`、`bypass.json`、
`config.json`。每个文件是 `{ "version": 1, "tolerance": 1e-6, "cases": [...] }`，每个 case
含 `initial` 与逐步的 `action` 及期望 `result` / `state` 快照。完整格式、动作语义与比较规则
见 `docs/api-contract.md` 的「规则一致性测试向量」一节。

重新生成向量（修改规则引擎或新增用例后）：

```bash
cd packages/rules
bun run scripts/generate-vectors.ts
```

向量由参考实现生成，`test/vectors.test.ts` 会回放全部向量并逐字段断言；Kotlin 端读取同一组
JSON 文件，以同一动作语义重放并比较 `result` 与 `state` 快照（数值容差 `tolerance`）。

## 校验与测试

```bash
cd packages/rules
bun run check   # tsc --noEmit
bun test        # 原型 20 项移植 + 分支测试 + 向量回放
```
