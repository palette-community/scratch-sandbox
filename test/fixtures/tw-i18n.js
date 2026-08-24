/**
 * Modern TW template-style fixture: Scratch.translate.setup() full-language dictionary + {id, default} block text.
 *
 * Dictionary capture semantics align with vm `tw-l10n.js`: setup() replaces the whole {locale: {id: text}} map;
 * lookup rule: explicit message.id, otherwise generateId `_${default}`; on miss fall back to default.
 * textI18n always includes 'en' + each dictionary language; zh-tw omits 'twi.whenFlag' → falls back to default.
 *
 * The golden baseline (tw-i18n.golden.json) was derived the same way as described in the pen-style.js header comment.
 */
(function (Scratch) {
  "use strict";

  Scratch.translate.setup({
    "zh-cn": {
      "twi.name": "国际化扩展",
      "twi.desc": "一个展示本地化的扩展",
      "twi.hello": "你好",
      "twi.hello.tip": "说你好",
      "twi.whenFlag": "当旗帜被点击",
      "twi.move": "移动 [STEPS] 步",
      "twi.face": "面向"
    },
    "zh-tw": {
      "twi.name": "國際化擴充",
      "twi.desc": "一個展示本地化的擴充",
      "twi.hello": "哈囉",
      "twi.hello.tip": "說哈囉",
      "twi.move": "移動 [STEPS] 步"
    }
  });

  class I18nExt {
    getInfo () {
      return {
        id: "twi18n",
        name: {id: "twi.name", default: "I18n Extension"},
        description: {id: "twi.desc", default: "An extension that demonstrates localization"},
        blocks: [
          {
            opcode: "hello",
            blockType: Scratch.BlockType.COMMAND,
            text: {id: "twi.hello", default: "hello"},
            tooltip: {id: "twi.hello.tip", default: "Say hello"}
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