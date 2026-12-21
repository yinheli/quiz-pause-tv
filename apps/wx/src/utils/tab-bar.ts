export type TabKey = "home" | "rules" | "report" | "me";

interface TabBarHandle {
  setActive?: (id: TabKey) => void;
  setData?: (data: { selected: TabKey }) => void;
}

interface PageWithTabBar {
  getTabBar?: () => TabBarHandle | null;
}

export function syncTabBar(page: unknown, id: TabKey): void {
  const source = page as PageWithTabBar;
  if (typeof source.getTabBar !== "function") return;
  const tabBar = source.getTabBar();
  if (!tabBar) return;
  if (typeof tabBar.setActive === "function") {
    tabBar.setActive(id);
    return;
  }
  if (typeof tabBar.setData === "function") tabBar.setData({ selected: id });
}
