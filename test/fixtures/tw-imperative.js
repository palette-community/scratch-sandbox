/**
 * TW 非标准扩展 fixture：imperative 风格——延迟注册（setTimeout）+ async getInfo
 * （getInfo 内 await）+ Scratch.translate() 动态文本。
 *
 * 黄金基线取数方式同 pen-style.js 头注释。
 */
(function (Scratch) {
  "use strict";

  const state = {ready: false};

  class Imperative {
    async getInfo () {
      // imperative 扩展的 getInfo 可以异步等待运行时状态
      await new Promise(resolve => setTimeout(resolve, 10));
      if (!state.ready) {
        throw new Error("not ready yet");
      }
      return {
        id: "imperative",
        name: Scratch.translate("Imperative"),
        blocks: [
          {
            opcode: "poll",
            blockType: Scratch.BlockType.REPORTER,
            text: Scratch.translate("poll [KEY]"),
            arguments: {
              KEY: {
                type: Scratch.ArgumentType.STRING,
                defaultValue: "a"
              }
            },
            disableMonitor: true
          },
          {
            opcode: "stream",
            blockType: Scratch.BlockType.HAT,
            text: Scratch.translate("when stream [URL] starts"),
            arguments: {
              URL: {
                type: Scratch.ArgumentType.STRING,
                defaultValue: "wss://example.com"
              }
            }
          }
        ],
        translations: {},
        targetTypes: [Scratch.TargetType.SPRITE]
      };
    }
  }

  setTimeout(() => {
    state.ready = true;
    Scratch.extensions.register(new Imperative());
  }, 5);
})(Scratch);