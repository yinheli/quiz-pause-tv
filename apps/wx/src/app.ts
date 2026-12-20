import { getApiBase, getDevUserId, isLoggedIn } from "./utils/session";

App({
  globalData: {
    apiBase: getApiBase(),
    devUserId: getDevUserId(),
    loggedIn: isLoggedIn(),
  },
  onLaunch() {
    this.globalData.apiBase = getApiBase();
    this.globalData.devUserId = getDevUserId();
    this.globalData.loggedIn = isLoggedIn();
  },
});
