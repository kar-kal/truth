// The OpenCode package entry. The engine and the adapter stay SDK-free; only this
// file imports the plugin SDK.
import { Plugin } from "@opencode/plugin"
import { registerTruth } from "./adapter.js"

export default Plugin.define({
  id: "truth",
  setup: (ctx) => registerTruth(ctx, ctx.options ?? {}),
})