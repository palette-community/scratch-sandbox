/**
 * Regression fixture for the README §i18n contract: a locale whose `%1..%N`
 * placeholder count does NOT match the primary (English) text must fall back
 * to English.
 *
 * A translation that drops or adds a placeholder ships text whose holes no
 * longer line up with the block's arguments — downstream .sb rendering either
 * misaligns the args or fails outright, so the mismatch is rejected wholesale.
 *
 * Case matrix:
 *   - `move`   : en has 1 placeholder; zh-cn drops it (0)      → fall back
 *   - `assign` : en has 2 placeholders; zh-cn keeps only 1      → fall back
 *   - `plain`  : 0 placeholders; zh-cn translation applies      → kept
 *   - zh-tw is well-formed throughout                           → kept
 */
(function (Scratch) {
  "use strict";

  Scratch.translate.setup({
    "zh-cn": {
      "mm.move": "移动步",
      "mm.assign": "设置 [A]",
      "mm.plain": "纯文本"
    },
    "zh-tw": {
      "mm.move": "移動 [STEPS] 步",
      "mm.assign": "設定 [A] 為 [B]",
      "mm.plain": "純文字"
    }
  });

  class MismatchExt {
    getInfo () {
      return {
        id: "mm18n",
        name: "Mismatch Extension",
        blocks: [
          {
            opcode: "move",
            blockType: Scratch.BlockType.COMMAND,
            text: {id: "mm.move", default: "move [STEPS] steps"},
            arguments: {
              STEPS: {type: Scratch.ArgumentType.NUMBER, defaultValue: 10}
            }
          },
          {
            opcode: "assign",
            blockType: Scratch.BlockType.COMMAND,
            text: {id: "mm.assign", default: "set [A] to [B]"},
            arguments: {
              A: {type: Scratch.ArgumentType.STRING, defaultValue: "a"},
              B: {type: Scratch.ArgumentType.STRING, defaultValue: "b"}
            }
          },
          {
            opcode: "plain",
            blockType: Scratch.BlockType.COMMAND,
            text: {id: "mm.plain", default: "plain text"}
          }
        ]
      };
    }
  }

  Scratch.extensions.register(new MismatchExt());
})(Scratch);
