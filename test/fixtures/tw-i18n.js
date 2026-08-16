/**
 * 现代 TW 模板风格 fixture：Scratch.translate.setup() 全语言字典 + {id, default} 块文本。
 *
 * 字典捕获语义对齐 vm `tw-l10n.js`：setup() 整体替换 {locale: {id: text}}；
 * 查找规则：显式 message.id，否则 generateId `_${default}`；未命中回退 default。
 * textI18n 恒含 'en' + 字典各语言；zh-tw 未提供 'twi.whenFlag' → 回退 default。
 *
 * 黄金基线（tw-i18n.golden.json）取数方式同 pen-style.js 头注释。
 */
(function (Scratch) {
  "use strict";

  Scratch.translate.setup({
    "zh-cn": {
      "twi.name": "国际化扩展",
      "twi.hello": "你好",
      "twi.whenFlag": "当旗帜被点击",
      "twi.move": "移动 [STEPS] 步",
      "twi.face": "面向"
    },
    "zh-tw": {
      "twi.name": "國際化擴充",
      "twi.hello": "哈囉",
      "twi.move": "移動 [STEPS] 步"
    }
  });

  class I18nExt {
    getInfo () {
      return {
        id: "twi18n",
        name: {id: "twi.name", default: "I18n Extension"},
        blocks: [
          {
            opcode: "hello",
            blockType: Scratch.BlockType.COMMAND,
            text: {id: "twi.hello", default: "hello"}
          },
          {
            opcode: "whenFlag",
            blockType: Scratch.BlockType.HAT,
            text: {id: "twi.whenFlag", default: "when flag clicked"}
          },
          {
            opcode: "plain",
            blockType: Scratch.BlockType.COMMAND,
            text: "plain text"
          },
          {
            opcode: "move",
            blockType: Scratch.BlockType.COMMAND,
            text: {id: "twi.move", default: "move [STEPS] steps"},
            arguments: {
              STEPS: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 10
              }
            }
          },
          {
            opcode: "pointTowards",
            blockType: Scratch.BlockType.COMMAND,
            text: {id: "twi.towards", default: "point towards [TARGET]"},
            arguments: {
              TARGET: {
                type: Scratch.ArgumentType.STRING,
                menu: "target",
                defaultValue: "mouse"
              }
            }
          }
        ],
        menus: {
          target: {
            items: [
              {text: {id: "twi.face", default: "mouse"}, value: "mouse"}
            ]
          }
        }
      };
    }
  }

  Scratch.extensions.register(new I18nExt());
})(Scratch);