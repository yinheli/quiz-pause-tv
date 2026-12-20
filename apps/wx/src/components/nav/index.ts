import { APP_COPY } from "../../core/copy";

const FALLBACK_STATUS_BAR_HEIGHT = 20;
const FALLBACK_NAV_BAR_HEIGHT = 44;
const FALLBACK_RIGHT_PADDING = 112;

function windowInfo(): Pick<WechatMiniprogram.WindowInfo, "statusBarHeight" | "windowWidth"> {
  return typeof wx.getWindowInfo === "function" ? wx.getWindowInfo() : wx.getSystemInfoSync();
}

function measureNav() {
  const info = windowInfo();
  const statusBarHeight = info.statusBarHeight || FALLBACK_STATUS_BAR_HEIGHT;
  let navBarHeight = FALLBACK_NAV_BAR_HEIGHT;
  let rightPadding = FALLBACK_RIGHT_PADDING;
  try {
    const menu = wx.getMenuButtonBoundingClientRect();
    if (menu && menu.width > 0 && menu.left > 0) {
      navBarHeight = menu.height + Math.max(menu.top - statusBarHeight, 0) * 2;
      rightPadding = info.windowWidth - menu.left + 8;
    }
  } catch {
    return { statusBarHeight, navBarHeight, rightPadding };
  }
  return { statusBarHeight, navBarHeight, rightPadding };
}

Component({
  properties: {
    title: {
      type: String,
      value: APP_COPY.appName,
    },
  },
  data: {
    statusBarHeight: FALLBACK_STATUS_BAR_HEIGHT,
    navBarHeight: FALLBACK_NAV_BAR_HEIGHT,
    rightPadding: FALLBACK_RIGHT_PADDING,
    totalHeight: FALLBACK_STATUS_BAR_HEIGHT + FALLBACK_NAV_BAR_HEIGHT,
  },
  lifetimes: {
    attached() {
      const measured = measureNav();
      this.setData({
        ...measured,
        totalHeight: measured.statusBarHeight + measured.navBarHeight,
      });
    },
  },
});
