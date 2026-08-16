/**
 * pen 风格官方标准扩展 fixture。
 *
 * 元数据与 TurboWarp/scratch-vm commit c4823421
 * `src/extensions/scratch3_pen/index.js`（MIT）的 getInfo() 一致（去掉实现函数，
 * formatMessage 断言已在浏览器中解析为英文字符串）。blockIconURI 为 pen 原版图标。
 *
 * 黄金基线（pen-style.golden.json）的取数方式：
 *   1. 用本包 parseExtension 解析本文件，输出快照 JSON；
 *   2. 逐字段人工核对 TurboWarp/scratch-vm commit c4823421 的
 *      `_prepareBlockInfo` / `_prepareMenuInfo` / `_convertBlockForScratchBlocks` /
 *      `_convertPlaceholders` 代码路径（含 README 记录的占位符连续编号化差异）；
 *   3. 核对无误后固化（改动 normalize.js 时若语义有意变更，须同步更新 golden）。
 * 本仓库中的 golden 为上述步骤的人工推导结果。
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