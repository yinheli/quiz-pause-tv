import { type FormEvent, useState } from "react";
import { adminApi, setToken } from "../api";
import { ErrorBanner } from "../components/ui";

export function LoginPage({ onAuthenticated }: { onAuthenticated: () => void }) {
  const [token, setTokenInput] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [checking, setChecking] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const candidate = token.trim();
    if (!candidate) {
      setError(new Error("请输入管理员令牌。"));
      return;
    }
    setChecking(true);
    setError(null);
    setToken(candidate);
    try {
      await adminApi.session();
      onAuthenticated();
    } catch (caught) {
      setToken(null);
      setError(caught);
    } finally {
      setChecking(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-ink text-lg font-bold text-sun">
            答
          </div>
          <h1 className="text-2xl font-bold text-ink">答题续看 · 运营后台</h1>
          <p className="mt-1 text-sm text-muted">题库、家庭与设备、受管应用维护</p>
        </div>

        <form onSubmit={handleSubmit} className="card space-y-4 p-6">
          <div>
            <label className="field-label" htmlFor="admin-token">
              管理员令牌
            </label>
            <input
              id="admin-token"
              type="password"
              className="field-input"
              value={token}
              onChange={(event) => setTokenInput(event.target.value)}
              placeholder="输入 CONSOLE_ADMIN_TOKEN"
              autoComplete="off"
              disabled={checking}
            />
            <p className="mt-2 text-xs leading-relaxed text-muted">
              令牌只保存在当前标签页的 sessionStorage 中，关闭标签页或退出登录即清除。
            </p>
          </div>

          <ErrorBanner error={error} />

          <button type="submit" className="btn btn-primary w-full" disabled={checking}>
            {checking ? "正在验证…" : "登录"}
          </button>

          <div className="rounded-lg border border-line bg-paper px-3 py-2.5 text-xs leading-relaxed text-muted">
            <p className="font-semibold text-ink">本地开发提示</p>
            <p className="mt-1">
              本地 API 在开发环境默认使用令牌
              <code className="mx-1 rounded bg-white px-1 py-0.5 font-mono text-ink">
                dev-console-admin-token
              </code>
              。生产环境请使用服务器环境变量中配置的
              <code className="mx-1 rounded bg-white px-1 py-0.5 font-mono text-ink">
                CONSOLE_ADMIN_TOKEN
              </code>
              ，不要在页面或仓库中保存真实密钥。
            </p>
          </div>
        </form>
      </div>
    </main>
  );
}
