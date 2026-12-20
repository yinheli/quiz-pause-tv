import { useEffect, useState } from "react";

import { adminApi, getToken, setToken, setUnauthorizedHandler } from "@/api";
import { Layout } from "@/components/Layout";
import { Loading } from "@/components/ui";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DevicesPage } from "@/pages/DevicesPage";
import { FamiliesPage } from "@/pages/FamiliesPage";
import { FamilyDetailPage } from "@/pages/FamilyDetailPage";
import { LoginPage } from "@/pages/LoginPage";
import { ManagedAppsPage } from "@/pages/ManagedAppsPage";
import { QuestionEditPage } from "@/pages/QuestionEditPage";
import { QuestionsPage } from "@/pages/QuestionsPage";
import { navigate, useLocation } from "@/router";

type AuthState = "checking" | "authed" | "guest";

function renderRoute(pathname: string) {
  if (pathname === "/questions" || pathname === "/questions/") return <QuestionsPage />;
  if (pathname === "/questions/new") return <QuestionEditPage questionId={null} />;
  const editMatch = /^\/questions\/([^/]+)\/edit$/.exec(pathname);
  if (editMatch?.[1]) return <QuestionEditPage questionId={decodeURIComponent(editMatch[1])} />;
  if (pathname === "/families" || pathname === "/families/") return <FamiliesPage />;
  const familyMatch = /^\/families\/([^/]+)$/.exec(pathname);
  if (familyMatch?.[1]) return <FamilyDetailPage familyId={decodeURIComponent(familyMatch[1])} />;
  if (pathname === "/devices" || pathname === "/devices/") return <DevicesPage />;
  if (pathname === "/managed-apps" || pathname === "/managed-apps/") return <ManagedAppsPage />;
  return (
    <Card className="mx-auto max-w-md text-center">
      <CardHeader>
        <CardTitle role="heading" aria-level={1}>
          页面不存在
        </CardTitle>
        <CardDescription>请从左侧导航选择要查看的内容。</CardDescription>
      </CardHeader>
    </Card>
  );
}

export function App() {
  const location = useLocation();
  const [auth, setAuth] = useState<AuthState>(() => (getToken() ? "checking" : "guest"));

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setToken(null);
      setAuth("guest");
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    if (!getToken()) {
      setAuth("guest");
      return;
    }
    let cancelled = false;
    adminApi
      .session()
      .then(() => {
        if (!cancelled) setAuth("authed");
      })
      .catch(() => {
        if (!cancelled) {
          setToken(null);
          setAuth("guest");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (auth === "authed" && (location.pathname === "/" || location.pathname === "/login")) {
      navigate("/questions", { replace: true });
    }
  }, [auth, location.pathname]);

  if (auth === "checking") {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="w-full max-w-md">
          <Loading label="正在验证管理员会话…" />
        </div>
      </div>
    );
  }

  if (auth === "guest") {
    return (
      <LoginPage
        onAuthenticated={() => {
          setAuth("authed");
          if (location.pathname === "/" || location.pathname === "/login") {
            navigate("/questions", { replace: true });
          }
        }}
      />
    );
  }

  const handleLogout = () => {
    setToken(null);
    setAuth("guest");
    navigate("/", { replace: true });
  };

  return (
    <Layout pathname={location.pathname} onLogout={handleLogout}>
      {location.pathname === "/" || location.pathname === "/login" ? (
        <Loading />
      ) : (
        renderRoute(location.pathname)
      )}
    </Layout>
  );
}
