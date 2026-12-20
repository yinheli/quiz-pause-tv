import { APP_COPY } from "../../core/copy";

Page({
  data: {
    copy: APP_COPY.boundaries,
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
