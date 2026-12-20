# QuizPause TV

面向家庭客厅场景的观看守护与互动答题 monorepo：Android TV 端负责观看时长守护、答题门禁与
休息提醒，家长端微信小程序负责家庭、规则、报告与临时解除，运营后台负责题库与家庭只读视图，
API 负责账号、设备、配置同步、账本与报告，另含静态落地页、共享包与纯 TypeScript 规则引擎。

当前处于早期开发阶段，尚未进行生产部署；接口、数据迁移与部署资产可能继续调整。

## 项目边界

- 这是家庭约定与引导层的守护工具，**不是不可绕过的系统级锁机方案**；真实防护边界由平台权限、
  家长设置与家长端恢复能力共同构成。
- 儿童端不接入广告，也不接入面向儿童的第三方追踪或分析 SDK；文案与交互保持温和、非惩罚性。
- 首期使用测试号与开发态登录替身，未接入正式微信登录、小程序码、订阅消息、手机号验证与支付。
- 电视端仅使用 Android 平台 View 与纯 Java/Kotlin 依赖，不引入 AndroidX/GMS，最低支持
  Android 5.0（API 21）。
- 仓库目前只包含工程实现与公开安全的工程约定；完整工程规范、分支/提交与验证矩阵见
  [AGENTS.md](AGENTS.md)。

## 仓库结构

| 路径                       | 说明                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------ |
| `apps/tv`                  | Kotlin Android TV 应用（平台 View、无 AndroidX；ZXing 二维码、kotlinx.serialization JSON） |
| `apps/wx`                  | 原生微信小程序 + TypeScript 家长端                                                         |
| `apps/console`             | React 19 + Vite + TypeScript + Tailwind v4 + shadcn/ui 运营后台                            |
| `apps/api`                 | Bun + Hono + postgres.js + Drizzle ORM API 与数据库迁移                                    |
| `apps/site`                | Vite + TypeScript 静态落地页                                                               |
| `packages/shared`          | 跨端共享类型与纯函数（`@quiz-pause/shared`）                                               |
| `packages/rules`           | 纯 TypeScript 规则引擎与 JSON 一致性测试向量（`@quiz-pause/rules`）                        |
| `packages/quiz-bank`       | 题库 schema、样例题与原创 SVG 图标（`@quiz-pause/quiz-bank`）                              |
| `bin/`                     | 仓库脚本：`verify.ts`、`doctor.ts`、`infra.ts`、`check-commits.ts`                         |
| `docker/`                  | 本地 PostgreSQL 18 Docker Compose                                                          |
| `deploy/`                  | 单机 Docker Compose + Caddy 部署资产（未自动部署）                                         |
| `.github/workflows/ci.yml` | GitHub Actions 持续集成                                                                    |

## 环境要求

- **Bun 1.4.4+**（依赖安装、脚本执行、单测与 `bun check --no-script` 类型检查）
- **moon 2.6.8**（`.prototools` 固定版本；推荐用 `proto` 管理）
- **Docker + Docker Compose v2**（本地 PostgreSQL 18）
- **JDK 17 + Android SDK**（platform 35、build-tools 35.0.0、platform-tools，仅 TV 构建需要）
- **微信开发者工具**（仅调试 `apps/wx` 时需要）
- **typos**（运行拼写检查时需要；CI 使用 `crate-ci/typos` action）

可先运行 `moon run root:doctor` 检查本机工具链、数据库、JDK 与 Android SDK 并查看修复提示。

## 快速开始

```bash
# 安装依赖
bun install

# 启动本地 PostgreSQL 18（127.0.0.1:5439），等待 healthy
moon run root:infra-up

# 初始化数据库：应用 Drizzle 迁移并写入样例题/默认受管应用
bun run --cwd apps/api migrate
bun run --cwd apps/api seed

# 启动 API（默认 http://localhost:8787，健康检查 GET /health）
bun run --cwd apps/api dev
```

需要自定义端口、数据库连接或本地管理员 token 时，复制 `apps/api/.env.example` 为
`apps/api/.env` 后修改。默认本地连接串为
`postgres://quizpause:quizpause_local@127.0.0.1:5439/quizpause`；本地示例管理员 token 为
`dev-console-admin-token`。

其他端：

```bash
# 运营后台（Vite 默认 5173，/api 代理到 127.0.0.1:8787）
bun run --cwd apps/console dev

# 静态落地页
bun run --cwd apps/site dev

# TV：构建 debug APK 并运行单测（需要 JDK 17 与 Android SDK 35）
cd apps/tv && ./gradlew assembleDebug testDebugUnitTest

# 家长端小程序：用微信开发者工具导入 apps/wx，使用测试号 touristappid，
# 并关闭“校验合法域名”以便访问本地 API
bun run --cwd apps/wx verify:api   # 可选：对本地 API 做字段对齐验证
```

本地数据目录默认位于仓库根 `.data/pg`（已忽略）。`moon run root:infra-reset` 会删除该目录并
重建数据库，属于破坏性操作，仅在明确需要清空本地数据时执行。

## 数据库与 Drizzle

- ORM 与迁移工具：**Drizzle ORM + Drizzle Kit**，驱动仍为 `postgres.js`。
- Schema：`apps/api/src/schema.ts`；配置：`apps/api/drizzle.config.ts`；生成的迁移与元数据：
  `apps/api/drizzle/`（需随代码入库，不要手工编辑生成的 SQL/快照）。
- 迁移记录表：`public.__drizzle_migrations`；迁移执行入口：`apps/api/src/migrate.ts`
  （`drizzle-orm/postgres-js/migrator`），容器启动时也会自动执行。
- 本地基线已从旧的手写 SQL 迁移切换为 Drizzle 基线迁移；当前没有生产部署，旧的本地开发库
  需要先 `moon run root:infra-reset` 再重新执行 `migrate` 与 `seed`。

常用命令：

```bash
bun run --cwd apps/api db:generate   # 修改 schema 后生成新迁移
bun run --cwd apps/api db:check      # 校验 schema 与迁移一致
bun run --cwd apps/api migrate       # 应用待执行迁移
bun run --cwd apps/api seed          # 写入样例题/默认受管应用；SEED_DEMO=1 可加演示家庭
```

## 常用命令

根任务（统一通过 `moon run <project>:<task>`）：

```bash
moon run root:doctor        # 检查本地工具链、数据库、JDK、Android SDK
moon run root:verify        # 跑完整验证（与 CI 使用同一入口）
moon run root:quality       # lint + typos + 提交信息检查 + 脚本自测
moon run root:lint          # oxlint --deny-warnings && oxfmt --check .
moon run root:format        # oxfmt --write .（不参与 CI）
moon run root:check-commits # 检查当前 HEAD 提交信息
moon run root:test-scripts  # 运行 bin/ 下的脚本测试
moon run root:infra-up      # 启动本地 PostgreSQL 并等待 healthy
moon run root:infra-status  # 查看容器状态
moon run root:infra-logs    # 跟随 PostgreSQL 日志
moon run root:infra-stop    # 停止容器（保留数据）
moon run root:infra-down    # 删除容器与网络（保留数据目录）
moon run root:infra-reset   # 删除本地数据目录并重建（破坏性）
```

按组验证（本地与 CI 共用，入口 `bin/verify.ts`）：

```bash
bun bin/verify.ts --list
bun bin/verify.ts --only repo
bun bin/verify.ts --only api
bun bin/verify.ts --only shared,wx
```

`api` 组在本地 PostgreSQL 不可达时会自动执行 `infra up`，然后执行 check、migrate、seed、
test、build 与 `/health` 冒烟。

质量工具：

- **Lint / Format**：Oxc 工具链 `oxlint` + `oxfmt`，配置为 `.oxlintrc.json` 与
  `.oxfmtrc.json`（2 空格、100 列、双引号、分号、LF；开启 import 排序与 Tailwind 类名排序）。
- **类型检查**：各包/应用的 `check` 脚本使用 `bun check --no-script`（必须带 `--no-script`，
  避免与同名 `check` 脚本递归）。
- **拼写检查**：`typos --hidden --config typos.toml`。
- **提交检查**：`bin/check-commits.ts` 校验提交信息格式。

项目任务：

| moon 项目   | 任务                     | 说明                                                                                                                 |
| ----------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `shared`    | `check`                  | 共享包类型检查；单测用 `bun run --cwd packages/shared test`                                                          |
| `rules`     | `check`、`test`          | 规则引擎类型检查、单测与 JSON 向量回放                                                                               |
| `quiz-bank` | `check`                  | 类型检查；单测用 `bun run --cwd packages/quiz-bank test`，资源校验用 `bun run --cwd packages/quiz-bank src/check.ts` |
| `site`      | `check`、`build`         | 落地页类型检查与构建                                                                                                 |
| `api`       | `check`、`test`、`build` | API 类型检查、集成/单元测试与构建                                                                                    |
| `console`   | `check`、`build`         | 运营后台类型检查与构建                                                                                               |
| `wx`        | `check`、`test`          | 小程序类型检查与纯逻辑单测                                                                                           |
| `tv`        | `check`                  | `./gradlew assembleDebug testDebugUnitTest`                                                                          |

完整验证与各改动区域的最小检查矩阵见 [AGENTS.md](AGENTS.md)。

## 测试与 CI

- 单元/集成测试统一使用 `bun test`；TV 使用 Gradle/JUnit 并回放 `packages/rules/vectors/*.json`。
- CI 位于 `.github/workflows/ci.yml`，只使用 GitHub 托管 `ubuntu-26.04`；通过
  `bun install --frozen-lockfile` 安装依赖，不包含真实密钥。
- Job 一览：
  - `repo`：typos、`bin/verify.ts --only repo`（Oxc lint/format 检查、脚本自测、提交信息检查）
    与 PR/push 提交范围检查；
  - `shared`：shared、rules、quiz-bank 的 check 与测试；
  - `api`：PostgreSQL 18 service，执行 check、Drizzle migrate、seed、test、build 与 `/health` 冒烟；
  - `tv`：JDK 17 + Android SDK 35，执行 `assembleDebug testDebugUnitTest` 并上传 debug APK；
  - `wx`、`site`、`console`：各自的 check/test/build；
  - `ci`：汇总 job（`if: always()`），作为唯一必需检查。
- 本地运行与 CI 相同验证入口：`moon run root:verify` 或 `bun bin/verify.ts --only <group>`。

## 提交规范

- 使用 Conventional Commits：`<type>(<scope>)!: <description>`，主题使用祈使句英文、小写开头、
  不以句号结尾；需要说明原因时写入正文。
- 允许的 `type`：`feat`、`fix`、`docs`、`style`、`refactor`、`perf`、`test`、`build`、`ci`、
  `chore`、`revert`。
- 允许的 `scope`：`site`、`api`、`console`、`wx`、`tv`、`shared`、`rules`、`quiz-bank`、`ci`、
  `docs`、`deploy`、`repo`、`deps`；多个 scope 用逗号分隔。`!` 表示破坏契约，需在 footer 写
  `BREAKING CHANGE:` 说明迁移方式。
- 分支名以 `feature/`、`bugfix/` 或 `hotfix/` 开头，后接 kebab-case 简短名称。
- 不要添加工具或 AI 归属 trailer。
- 本地校验：`bun bin/check-commits.ts`、`bun bin/check-commits.ts --range <base>..<head>`，
  脚本自测用 `bun test bin/`。

## 许可证与第三方许可

- 本仓库代码为专有软件，**All rights reserved**；未经著作权人书面许可，不得使用、复制、修改
  或分发。完整条款见 [LICENSE](LICENSE)。公开可见不等于授予使用许可。
- 第三方组件版权与许可归各自作者所有。主要第三方归属包括：ZXing Core
  （`com.google.zxing:core`，Apache License 2.0，用于 TV 端二维码矩阵编码；详见
  [apps/tv/THIRD_PARTY_NOTICES.md](apps/tv/THIRD_PARTY_NOTICES.md)）、
  kotlinx.serialization（Apache License 2.0，用于 TV 端 JSON）、Drizzle ORM / Drizzle Kit
  （Apache License 2.0）、Oxc `oxlint`/`oxfmt`（MIT）、Hono（MIT）、React（MIT）、
  Vite（MIT）与 Tailwind CSS（MIT）。其余依赖的许可证以各自软件包为准。
