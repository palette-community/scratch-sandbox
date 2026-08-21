/**
 * TW non-standard-extension fixture: imperative style — deferred registration (setTimeout) + async getInfo
 * (await inside getInfo) + Scratch.translate() dynamic text.
 *
 * The golden baseline was derived the same way as described in the pen-style.js header comment.
 */
(function (Scratch) {
  "use strict";

  const state = {ready: false};

  class Imperative {
    async getInfo () {
      // An imperative extension's getInfo can asynchronously wait for runtime state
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