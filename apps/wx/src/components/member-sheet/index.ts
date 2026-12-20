import { APP_COPY } from "../../core/copy";

Component({
  properties: {
    show: {
      type: Boolean,
      value: false,
    },
  },
  data: {
    copy: APP_COPY.member,
  },
  methods: {
    onClose() {
      this.triggerEvent("close");
    },
    noop() {},
  },
});
