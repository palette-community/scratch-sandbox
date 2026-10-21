/**
 * i18n collision fixture: two DISTINCT {id, default} pairs resolve to the SAME
 * text in the active locale ("twi.a" and "twi.b" both translate to "同一个"
 * in zh-cn). The reverse-recovery index must keep both candidates and resolve
 * deterministically (first recorded wins) instead of letting the last
 * translate() call silently overwrite the earlier one.
 *
 * "twi.legacy" additionally exercises the string-message path: the extension
 * pre-resolves the text through Scratch.translate() and the snapshot side has
 * to recover {id, default} from the resolved string.
 */
(function (Scratch) {
  "use strict";

  Scratch.translate.setup({
    "zh-cn": {
      "twi.a": "同一个",
      "twi.b": "同一个",
      "twi.c": "另一个"
    },
    "zh-tw": {
      "twi.a": "同一個",
      "twi.b": "同一個"
    }
  });

  class CollisionExt {
    getInfo () {
      return {
        id: "twicollide",
        blocks: [
          {
            opcode: "first",
            blockType: Scratch.BlockType.COMMAND,
            text: {id: "twi.a", default: "first default"}
          },
          {
            opcode: "second",
            blockType: Scratch.BlockType.COMMAND,
            text: {id: "twi.b", default: "second default"}
          },
          {
            opcode: "third",
            blockType: Scratch.BlockType.COMMAND,
            text: {id: "twi.c", default: "third default"}
          },
          {
            opcode: "legacy",
            blockType: Scratch.BlockType.COMMAND,
            // Pre-resolved string: recovery must map it back to {id, default}.
            text: Scratch.translate({id: "twi.a", default: "first default"})
          }
        ]
      };
    }
  }

  Scratch.extensions.register(new CollisionExt());
})(Scratch);
