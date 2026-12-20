Component({
  properties: {
    toast: {
      type: String,
      value: "",
    },
    loading: {
      type: Boolean,
      value: false,
    },
    loadingText: {
      type: String,
      value: "加载中…",
    },
  },
  methods: {
    noop() {},
  },
});
