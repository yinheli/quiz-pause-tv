import {
  AppWindowIcon,
  BookOpenIcon,
  LogOutIcon,
  MonitorSmartphoneIcon,
  UsersIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { AppLink } from "@/components/AppLink";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { to: "/questions", label: "题库管理", match: "/questions", icon: BookOpenIcon },
  { to: "/families", label: "家庭", match: "/families", icon: UsersIcon },
  { to: "/devices", label: "设备", match: "/devices", icon: MonitorSmartphoneIcon },
  { to: "/managed-apps", label: "受管应用", match: "/managed-apps", icon: AppWindowIcon },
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
      <aside className="border-b border-border bg-card md:min-h-screen md:w-56 md:shrink-0 md:border-r md:border-b-0">
        <div className="flex items-center gap-2.5 px-4 py-4 md:px-5">
          <span
            className="flex size-9 items-center justify-center rounded-lg bg-foreground text-base font-bold text-sun"
            aria-hidden="true"
          >
            答
          </span>
          <div className="leading-tight">
            <div className="text-sm font-bold text-foreground">答题续看</div>
            <div className="text-xs text-muted-foreground">运营后台</div>
          </div>
        </div>
        <nav
          className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:px-3 md:pb-4"
          aria-label="主导航"
        >
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.match || pathname.startsWith(`${item.match}/`);
            const Icon = item.icon;
            return (
              <AppLink
                key={item.to}
                to={item.to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active ? "bg-accent text-accent-foreground" : "text-foreground hover:bg-muted",
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {item.label}
              </AppLink>
            );
          })}
        </nav>
        <div className="hidden md:block">
          <Separator />
          <div className="px-5 py-4">
            <p className="text-xs text-muted-foreground">管理员会话</p>
            <Button type="button" variant="link" size="sm" className="mt-2" onClick={onLogout}>
              <LogOutIcon data-icon="inline-start" />
              退出登录
            </Button>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-3 md:hidden">
          <span className="text-sm font-semibold text-foreground">管理员会话</span>
          <Button type="button" variant="link" size="sm" onClick={onLogout}>
            <LogOutIcon data-icon="inline-start" />
            退出登录
          </Button>
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}
