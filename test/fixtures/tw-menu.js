/**
 * TW non-standard-extension fixture: dynamic menu (items is a function-name string) + acceptReporters + boolean/conditional.
 *
 * The golden baseline was derived the same way as described in the pen-style.js header comment (load this file, then take vm output in the browser).
 */
(function (Scratch) {
  "use strict";

  class MenuExt {
    getDynamicItems () {
      return [
        {text: "first", value: "first"},
        {text: "second", value: "second"}
      ];
    }

    getInfo () {
      return {
        id: "twmenu",
        name: "TW Menu",
        menus: {
          color: {
            acceptReporters: true,
            items: [
              {text: "red", value: "red"},
              {text: "green", value: "green"}
            ]
          },
          dynamic: {
            items: "getDynamicItems"
          }
        },
        blocks: [
          {
            opcode: "paint",
            blockType: Scratch.BlockType.COMMAND,
            text: "paint [COLOR]",
            arguments: {
              COLOR: {
                type: Scratch.ArgumentType.STRING,
                menu: "color",
                defaultValue: "red"
              }
            }
          },
          {
            opcode: "which",
            blockType: Scratch.BlockType.REPORTER,
            text: "which [ITEM]",
            arguments: {
              ITEM: {
                type: Scratch.ArgumentType.STRING,
                menu: "dynamic"
              }
            }
          },
          {
            opcode: "compare",
            blockType: Scratch.BlockType.BOOLEAN,
            text: "compare [A] to [B]",
            arguments: {
              A: {
                type: Scratch.ArgumentType.STRING,
                defaultValue: "x"
              },
              B: {
                type: Scratch.ArgumentType.STRING,
                defaultValue: "y"
              }
            }
          },
          {
            opcode: "whenClicked",
            blockType: Scratch.BlockType.HAT,
            text: "when [TARGET] clicked",
            arguments: {
              TARGET: {
                type: Scratch.ArgumentType.STRING,
                menu: "color",
                defaultValue: "green"
              }
            },
            isEdgeActivated: false,
            shouldRestartExistingThreads: true
          },
          {
            opcode: "branch",
            blockType: Scratch.BlockType.CONDITIONAL,
            text: "if [COND] then run",
            arguments: {
              COND: {
                type: Scratch.ArgumentType.BOOLEAN
              }
            }
          }
        ]
      };
    }
  }

  Scratch.extensions.register(new MenuExt());
})(Scratch);