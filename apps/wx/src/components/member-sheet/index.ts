import { APP_COPY } from "../../core/copy";

Component({
  properties: {
    show: {
      type: Boolean,
      value: false,
      observer() {
        if (this.data.closing) this.setData({ closing: false });
      },
    },
  },
  data: {
    copy: APP_COPY.member,
    closing: false,
  },
  methods: {
    onClose() {
      if (this.data.closing) return;
      this.setData({ closing: true });
      setTimeout(() => {
        if (!this.data.closing) return;
        this.triggerEvent("close");
      }, 220);
    },
    noop() {},
  },
});
