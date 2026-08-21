/**
 * TW non-standard-extension fixture: color defaults, angle/matrix/note/boolean argument types,
 * plus hat/event/loop blocks, label, and separator.
 *
 * The golden baseline was derived the same way as described in the pen-style.js header comment.
 */
(function (Scratch) {
  "use strict";

  class Features {
    getInfo () {
      return {
        id: "twfeatures",
        name: "TW Features",
        blocks: [
          "---",
          {
            blockType: Scratch.BlockType.LABEL,
            text: "Color pickers"
          },
          {
            opcode: "setFill",
            blockType: Scratch.BlockType.COMMAND,
            text: "set fill to [COLOR]",
            arguments: {
              COLOR: {
                type: Scratch.ArgumentType.COLOR,
                defaultValue: "#4c97ff"
              }
            }
          },
          {
            opcode: "rotateBy",
            blockType: Scratch.BlockType.COMMAND,
            text: "rotate by [ANGLE] degrees",
            arguments: {
              ANGLE: {
                type: Scratch.ArgumentType.ANGLE,
                defaultValue: 90
              }
            }
          },
          {
            opcode: "ledRow",
            blockType: Scratch.BlockType.REPORTER,
            text: "led row [MATRIX]",
            arguments: {
              MATRIX: {
                type: Scratch.ArgumentType.MATRIX,
                defaultValue: "000000000"
              }
            }
          },
          {
            opcode: "playTone",
            blockType: Scratch.BlockType.COMMAND,
            text: "play note [NOTE]",
            arguments: {
              NOTE: {
                type: Scratch.ArgumentType.NOTE,
                defaultValue: 60
              }
            }
          },
          {
            opcode: "checkFlag",
            blockType: Scratch.BlockType.REPORTER,
            text: "flag [B]",
            arguments: {
              B: {
                type: Scratch.ArgumentType.BOOLEAN,
                defaultValue: false
              }
            }
          },
          {
            opcode: "onSpriteMove",
            blockType: Scratch.BlockType.HAT,
            text: "when [SPRITE] moves",
            arguments: {
              SPRITE: {
                type: Scratch.ArgumentType.STRING,
                defaultValue: "cat"
              }
            }
          },
          {
            opcode: "broadcastReceived",
            blockType: Scratch.BlockType.EVENT,
            text: "when message [MSG] received",
            arguments: {
              MSG: {
                type: Scratch.ArgumentType.STRING,
                defaultValue: "go"
              }
            }
          },
          {
            opcode: "repeatTimes",
            blockType: Scratch.BlockType.LOOP,
            text: "repeat [N] times",
            arguments: {
              N: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 10
              }
            }
          }
        ]
      };
    }
  }

  Scratch.extensions.register(new Features());
})(Scratch);