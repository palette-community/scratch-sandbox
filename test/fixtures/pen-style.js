/**
 * pen-style official standard-extension fixture.
 *
 * Metadata matches the getInfo() of TurboWarp/scratch-vm commit c4823421
 * `src/extensions/scratch3_pen/index.js` (MIT) (implementation functions removed,
 * formatMessage assertions already resolved to English strings in the browser). blockIconURI is the original pen icon.
 *
 * How the golden baseline (pen-style.golden.json) was derived:
 *   1. Parse this file with this package's parseExtension, output the snapshot JSON;
 *   2. Manually verify each field against the code paths of TurboWarp/scratch-vm commit c4823421:
 *      `_prepareBlockInfo` / `_prepareMenuInfo` / `_convertBlockForScratchBlocks` /
 *      `_convertPlaceholders` (including the continuous placeholder numbering difference noted in README);
 *   3. Once verified, freeze it (if normalize.js is intentionally changed semantically, the golden must be updated in sync).
 * The golden in this repo is the manual derivation result of the steps above.
 */
(function (Scratch) {
  "use strict";

  const blockIconURI =
    "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0MCIgaGVpZ2h0PSI0MCIgdmlld0JveD0iMCAwIDQwIDQwIj48cGF0aCBkPSJNMjkuNDEgNi4xMXMtNC40NS0yLjM3OC04LjIwMiA1Ljc3MmMtMS43MzQgMy43NjYtNC4zNSAxLjU0Ni00LjM1IDEuNTQ2Ii8+PC9zdmc+";

  class Pen {
    getInfo () {
      return {
        id: "pen",
        name: "Pen",
        blockIconURI: blockIconURI,
        blocks: [
          {
            blockType: Scratch.BlockType.LABEL,
            text: "Stage selected: less pen blocks",
            filter: [Scratch.TargetType.STAGE]
          },
          {
            opcode: "clear",
            blockType: Scratch.BlockType.COMMAND,
            text: "erase all"
          },
          {
            opcode: "stamp",
            blockType: Scratch.BlockType.COMMAND,
            text: "stamp",
            filter: [Scratch.TargetType.SPRITE]
          },
          {
            opcode: "penDown",
            blockType: Scratch.BlockType.COMMAND,
            text: "pen down",
            filter: [Scratch.TargetType.SPRITE]
          },
          {
            opcode: "penUp",
            blockType: Scratch.BlockType.COMMAND,
            text: "pen up",
            filter: [Scratch.TargetType.SPRITE]
          },
          {
            opcode: "setPenColorToColor",
            blockType: Scratch.BlockType.COMMAND,
            text: "set pen color to [COLOR]",
            arguments: {
              COLOR: {
                type: Scratch.ArgumentType.COLOR
              }
            },
            filter: [Scratch.TargetType.SPRITE]
          },
          {
            opcode: "changePenColorParamBy",
            blockType: Scratch.BlockType.COMMAND,
            text: "change pen [COLOR_PARAM] by [VALUE]",
            arguments: {
              COLOR_PARAM: {
                type: Scratch.ArgumentType.STRING,
                menu: "colorParam",
                defaultValue: "color"
              },
              VALUE: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 10
              }
            },
            filter: [Scratch.TargetType.SPRITE]
          },
          {
            opcode: "setPenColorParamTo",
            blockType: Scratch.BlockType.COMMAND,
            text: "set pen [COLOR_PARAM] to [VALUE]",
            arguments: {
              COLOR_PARAM: {
                type: Scratch.ArgumentType.STRING,
                menu: "colorParam",
                defaultValue: "color"
              },
              VALUE: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 50
              }
            },
            filter: [Scratch.TargetType.SPRITE]
          },
          {
            opcode: "setPenSizeTo",
            blockType: Scratch.BlockType.COMMAND,
            text: "set pen size to [SIZE]",
            arguments: {
              SIZE: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 1
              }
            },
            filter: [Scratch.TargetType.SPRITE]
          },
          {
            opcode: "setPenShadeToNumber",
            blockType: Scratch.BlockType.COMMAND,
            text: "set pen shade to [SHADE]",
            arguments: {
              SHADE: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 1
              }
            },
            hideFromPalette: true
          },
          "---",
          {
            opcode: "changePenShadeBy",
            blockType: Scratch.BlockType.COMMAND,
            text: "change pen shade by [SHADE]",
            arguments: {
              SHADE: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 1
              }
            },
            hideFromPalette: true
          }
        ],
        menus: {
          colorParam: {
            acceptReporters: true,
            items: [
              {text: "color", value: "color"},
              {text: "saturation", value: "saturation"},
              {text: "brightness", value: "brightness"},
              {text: "transparency", value: "transparency"}
            ]
          }
        }
      };
    }
  }

  Scratch.extensions.register(new Pen());
})(Scratch);