import type { TabKey } from "../utils/tab-bar";

interface TabItem {
  id: TabKey;
  label: string;
  pagePath: string;
  icon: string;
  activeIcon: string;
  motion: string;
}

interface MotionHost {
  data: {
    selected: TabKey;
    animating: TabKey | "";
  };
  setData(data: { selected?: TabKey; animating?: TabKey | "" }, callback?: () => void): void;
}

const TABS: TabItem[] = [
  {
    id: "home",
    label: "首页",
    pagePath: "pages/home/index",
    icon: "/assets/tabbar/home.png",
    activeIcon: "/assets/tabbar/home-active.png",
    motion: "hop",
  },
  {
    id: "rules",
    label: "规则",
    pagePath: "pages/rules/index",
    icon: "/assets/tabbar/rules.png",
    activeIcon: "/assets/tabbar/rules-active.png",
    motion: "wobble",
  },
  {
    id: "report",
    label: "报告",
    pagePath: "pages/report/index",
    icon: "/assets/tabbar/report.png",
    activeIcon: "/assets/tabbar/report-active.png",
    motion: "rise",
  },
  {
    id: "me",
    label: "我的",
    pagePath: "pages/me/index",
    icon: "/assets/tabbar/me.png",
    activeIcon: "/assets/tabbar/me-active.png",
    motion: "squish",
  },
];

const TAB_BY_ROUTE: Record<string, TabKey> = {
  "pages/home/index": "home",
  "pages/rules/index": "rules",
  "pages/report/index": "report",
  "pages/me/index": "me",
};

const motionTimers = new WeakMap<object, ReturnType<typeof setTimeout>>();
const blockedTabs = new WeakSet<object>();

function isTabKey(value: string): value is TabKey {
  return value === "home" || value === "rules" || value === "report" || value === "me";
}

function currentRoute(): string {
  const pages = getCurrentPages();
  return pages[pages.length - 1]?.route ?? "";
}

function clearMotionTimer(host: object): void {
  const timer = motionTimers.get(host);
  if (!timer) return;
  clearTimeout(timer);
  motionTimers.delete(host);
}

function playMotion(host: MotionHost, id: TabKey, patch: { selected?: TabKey } = {}): void {
  clearMotionTimer(host);
  host.setData({ ...patch, animating: id });
  const timer = setTimeout(() => {
    motionTimers.delete(host);
    if (host.data.animating === id) host.setData({ animating: "" });
  }, 720);
  motionTimers.set(host, timer);
}

function replayMotion(host: MotionHost, id: TabKey): void {
  clearMotionTimer(host);
  host.setData({ animating: "" }, () => {
    wx.nextTick(() => {
      if (host.data.selected === id) playMotion(host, id);
    });
  });
}

Component({
  data: {
    tabs: TABS,
    selected: "home" as TabKey,
    animating: "" as TabKey | "",
  },

  lifetimes: {
    attached() {
      const host = this as unknown as MotionHost;
      const selected = TAB_BY_ROUTE[currentRoute()] ?? "home";
      playMotion(host, selected, { selected });
    },
    detached() {
      clearMotionTimer(this);
    },
  },

  methods: {
    setBlocked(blocked: boolean) {
      if (blocked) blockedTabs.add(this);
      else blockedTabs.delete(this);
    },

    setActive(id: string) {
      if (!isTabKey(id)) return;
      const host = this as unknown as MotionHost;
      const selectedChanged = host.data.selected !== id;
      if (selectedChanged) {
        playMotion(host, id, { selected: id });
        return;
      }
      if (host.data.animating === id) return;
      playMotion(host, id);
    },

    onTap(event: WechatMiniprogram.TouchEvent) {
      if (blockedTabs.has(this)) return;
      const host = this as unknown as MotionHost;
      const rawId = event.currentTarget.dataset.id as string | undefined;
      if (!rawId || !isTabKey(rawId)) return;
      const tab = TABS.find((item) => item.id === rawId);
      if (!tab) return;
      if (rawId === host.data.selected) {
        replayMotion(host, rawId);
        wx.pageScrollTo({ scrollTop: 0, duration: 260 });
        return;
      }
      const url = `/${tab.pagePath}`;
      wx.switchTab({
        url,
        fail: () => wx.reLaunch({ url }),
      });
    },
  },
});
