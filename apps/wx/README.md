# 答题续看 · 家长端小程序（apps/wx）

原生微信小程序 + TypeScript 实现，使用测试号 `touristappid`，不依赖跨端框架。

## 目录

- `project.config.json`：微信开发者工具项目配置（`touristappid`、`useCompilerPlugins: ["typescript"]`、`miniprogramRoot: "src/"`）。
- `src/`：小程序源码，同时是 TypeScript 编译根目录。
  - `pages/`：欢迎与开发登录、创建家庭、扫码/配对码绑定、已绑定/未绑定首页、规则页、报告页、我的、守护边界、隐私说明。
  - `components/`：全局反馈（toast / 加载）、底部导航、会员权益弹层。
  - `core/`：可被 `bun test` 直接运行的纯逻辑（规则校验、文案、时间与状态映射、错误映射、ID 生成）。这些纯逻辑与 `@quiz-pause/shared` 对齐，单测会做逐项一致性断言；运行时保持本地实现，避免小程序无法解析 workspace TS 依赖。
  - `utils/`：会话存储、网络层（Bearer token / Idempotency-Key / 服务端校时 / 401 回登录）、API 封装。
- `test/core.test.ts`：纯逻辑单测（`bun test`）。
- `scripts/verify-api.ts`：对本地 API 的端到端字段对齐校验（不依赖微信开发者工具）。

## 本地命令

```bash
bun install
moon run wx:check    # tsc --noEmit
moon run wx:test     # bun test
```

## 在微信开发者工具中打开

1. 先启动本地 API（默认 `http://localhost:8787`），例如在仓库根目录执行 `bun run --cwd apps/api start`。
2. 用微信开发者工具导入 `apps/wx`，AppID 使用测试号（`touristappid`），并确认已开启“不校验合法域名”以便访问本地 API。
3. 欢迎页点击「微信授权登录」会调用 `POST /api/auth/dev-login` 创建开发态会话；欢迎页底部「开发设置」可修改开发账号标识与 API 地址。
4. 创建家庭后进入未绑定首页，点击「扫码绑定电视」：可调用 `wx.scanCode` 扫描电视二维码，失败时降级为手动输入 6 位配对码；确认后调用 `/api/binding/resolve` 与 `/api/binding/claim`。

## 验证本地 API 字段对齐

先启动本地 API（`DATABASE_URL` 默认指向本地 PostgreSQL 5439），再运行：

```bash
bun run --cwd apps/wx verify:api
```

脚本覆盖健康检查、开发登录、创建家庭、免费/会员规则、绑定票据解析与认领、设备离线/在线、临时解除创建/延长/结束、会员报告、TV 同步与答题、解绑与退出登录。可用 `WX_VERIFY_API_BASE` 指定 API 地址，用 `CONSOLE_ADMIN_TOKEN` 指定管理员令牌（本地默认 `dev-console-admin-token`）。

## 说明

- 不实现依赖正式 AppID 的能力：正式微信登录、小程序码生成、订阅消息、手机号验证与微信支付均未接入；登录为开发态替身，会员开通入口展示“暂未开放”。
- 微信开发者工具的 `wx.request` 类型未列出 `PATCH`，网络层不使用 `PATCH`；`PATCH /api/family` 在小程序内统一走 `PUT /api/family`（API 契约保留 `PATCH /api/family` 作为等价别名，供支持 `PATCH` 的运营后台等客户端使用）。本地验证脚本已验证该契约端点本身工作正常。
- 小程序内页面导航使用自定义底部导航与 `wx.reLaunch`，样式使用暖阳主题 token（`src/app.wxss`）。
