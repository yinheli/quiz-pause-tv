export const TABS = [
  { id: "home", label: "首页", url: "/pages/home/index" },
  { id: "rules", label: "规则", url: "/pages/rules/index" },
  { id: "report", label: "报告", url: "/pages/report/index" },
  { id: "me", label: "我的", url: "/pages/me/index" },
];

Component({
  properties: {
    active: {
      type: String,
      value: "home",
    },
  },
  data: {
    tabs: TABS,
  },
  methods: {
    onTap(event: WechatMiniprogram.TouchEvent) {
      const url = event.currentTarget.dataset.url as string | undefined;
      if (!url) return;
      const pages = getCurrentPages();
      const current = pages[pages.length - 1];
      const route = current ? current.route : "";
      if (route && `/${route}` === url) return;
      wx.reLaunch({ url });
    },
  },
});
