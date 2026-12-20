import type { ReactNode } from "react";
import { AppLink } from "./AppLink";

const NAV_ITEMS = [
  { to: "/questions", label: "题库管理", match: "/questions" },
  { to: "/families", label: "家庭", match: "/families" },
  { to: "/devices", label: "设备", match: "/devices" },
  { to: "/managed-apps", label: "受管应用", match: "/managed-apps" },
];

export function Layout({
  pathname,
  onLogout,
  children,
}: {
  pathname: string;
  onLogout: () => void;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen md:flex">
      <aside className="border-b border-line bg-card md:min-h-screen md:w-56 md:shrink-0 md:border-r md:border-b-0">
        <div className="flex items-center gap-2.5 px-4 py-4 md:px-5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-ink text-base font-bold text-sun">
            答
          </span>
          <div className="leading-tight">
            <div className="text-sm font-bold text-ink">答题续看</div>
            <div className="text-xs text-muted">运营后台</div>
          </div>
        </div>
        <nav
          className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:px-3 md:pb-4"
          aria-label="主导航"
        >
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.match || pathname.startsWith(`${item.match}/`);
            return (
              <AppLink
                key={item.to}
                to={item.to}
                className={`shrink-0 rounded-lg px-3 py-2 text-sm font-medium ${
                  active ? "bg-accent-soft text-accent-deep" : "text-ink hover:bg-paper"
                }`}
              >
                {item.label}
              </AppLink>
            );
          })}
        </nav>
        <div className="hidden border-t border-line px-5 py-4 md:block">
          <p className="text-xs text-muted">管理员会话</p>
          <button type="button" className="btn-link mt-2 text-sm" onClick={onLogout}>
            退出登录
          </button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex items-center justify-between gap-3 border-b border-line bg-card px-4 py-3 md:hidden">
          <span className="text-sm font-semibold text-ink">管理员会话</span>
          <button type="button" className="btn-link text-sm" onClick={onLogout}>
            退出登录
          </button>
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}
