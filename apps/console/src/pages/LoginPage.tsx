import { KeyRoundIcon, LogInIcon } from "lucide-react";
import { type FormEvent, useState } from "react";

import { adminApi, setToken } from "@/api";
import { ErrorBanner } from "@/components/ui";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export function LoginPage({ onAuthenticated }: { onAuthenticated: () => void }) {
  const [token, setTokenInput] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const candidate = token.trim();
    if (!candidate) {
      setTokenError("请输入管理员令牌。");
      return;
    }
    setTokenError(null);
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
        <div className="mb-6 flex flex-col items-center gap-1 text-center">
          <div
            className="mb-2 flex size-12 items-center justify-center rounded-xl bg-foreground text-lg font-bold text-sun"
            aria-hidden="true"
          >
            答
          </div>
          <h1 className="text-2xl font-bold text-foreground">答题续看 · 运营后台</h1>
          <p className="text-sm text-muted-foreground">题库、家庭与设备、受管应用维护</p>
        </div>

        <Card>
          <CardContent>
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <FieldGroup>
                <Field data-invalid={tokenError !== null}>
                  <FieldLabel htmlFor="admin-token">管理员令牌</FieldLabel>
                  <Input
                    id="admin-token"
                    type="password"
                    value={token}
                    onChange={(event) => {
                      setTokenInput(event.target.value);
                      if (tokenError) setTokenError(null);
                    }}
                    placeholder="输入 CONSOLE_ADMIN_TOKEN"
                    autoComplete="off"
                    disabled={checking}
                    aria-invalid={tokenError !== null}
                  />
                  <FieldDescription>
                    令牌只保存在当前标签页的 sessionStorage 中，关闭标签页或退出登录即清除。
                  </FieldDescription>
                  {tokenError ? <FieldError>{tokenError}</FieldError> : null}
                </Field>
              </FieldGroup>

              <ErrorBanner error={error} />

              <Button type="submit" className="w-full" disabled={checking}>
                <LogInIcon data-icon="inline-start" />
                {checking ? "正在验证…" : "登录"}
              </Button>

              <Alert>
                <KeyRoundIcon />
                <AlertTitle>本地开发提示</AlertTitle>
                <AlertDescription>
                  本地 API 在开发环境默认使用令牌
                  <code className="mx-1 rounded bg-muted px-1 py-0.5 font-mono text-foreground">
                    dev-console-admin-token
                  </code>
                  。生产环境请使用服务器环境变量中配置的
                  <code className="mx-1 rounded bg-muted px-1 py-0.5 font-mono text-foreground">
                    CONSOLE_ADMIN_TOKEN
                  </code>
                  ，不要在页面或仓库中保存真实密钥。
                </AlertDescription>
              </Alert>
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
