import { APP_COPY } from "../../core/copy";

Page({
  data: {
    copy: APP_COPY.privacy,
    boundariesEntry: APP_COPY.me.boundariesEntry,
  },
  onOpenBoundaries() {
    wx.navigateTo({ url: "/pages/boundaries/index" });
  },
  onBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack();
    } else {
      wx.reLaunch({ url: "/pages/me/index" });
    }
  },
});
