/**
 * music-style official standard-extension fixture.
 *
 * Metadata matches the getInfo() of TurboWarp/scratch-vm commit c4823421
 * `src/extensions/scratch3_music/index.js` (MIT) (implementation functions removed,
 * formatMessage and menu-building results inlined). blockIconURI/menuIconURI are the original music icons.
 *
 * The golden baseline (music-style.golden.json) was derived the same way as described in the pen-style.js header comment.
 */
(function (Scratch) {
  "use strict";

  const blockIconURI =
    "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0MCIgaGVpZ2h0PSI0MCIgdmlld0JveD0iMCAwIDQwIDQwIj48cGF0aCBkPSJNMjkuNDEgNi4xMXMtNC40NS0yLjM3OC04LjIwMiA1Ljc3MiIvPjwvc3ZnPg==";
  const menuIconURI =
    "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0MCIgaGVpZ2h0PSI0MCIgdmlld0JveD0iMCAwIDQwIDQwIj48cGF0aCBkPSJNMTAgMTBoMjB2MjBoLTIweiIvPjwvc3ZnPg==";

  class Music {
    getInfo () {
      return {
        id: "music",
        name: "Music",
        menuIconURI: menuIconURI,
        blockIconURI: blockIconURI,
        blocks: [
          {
            opcode: "playDrumForBeats",
            blockType: Scratch.BlockType.COMMAND,
            text: "play drum [DRUM] for [BEATS] beats",
            arguments: {
              DRUM: {
                type: Scratch.ArgumentType.NUMBER,
                menu: "DRUM",
                defaultValue: 1
              },
              BEATS: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 0.25
              }
            }
          },
          {
            opcode: "midiPlayDrumForBeats",
            blockType: Scratch.BlockType.COMMAND,
            text: "play drum [DRUM] for [BEATS] beats",
            arguments: {
              DRUM: {
                type: Scratch.ArgumentType.NUMBER,
                menu: "DRUM",
                defaultValue: 1
              },
              BEATS: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 0.25
              }
            },
            hideFromPalette: true
          },
          {
            opcode: "restForBeats",
            blockType: Scratch.BlockType.COMMAND,
            text: "rest for [BEATS] beats",
            arguments: {
              BEATS: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 0.25
              }
            }
          },
          {
            opcode: "playNoteForBeats",
            blockType: Scratch.BlockType.COMMAND,
            text: "play note [NOTE] for [BEATS] beats",
            arguments: {
              NOTE: {
                type: Scratch.ArgumentType.NOTE,
                defaultValue: 60
              },
              BEATS: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 0.25
              }
            }
          },
          {
            opcode: "setInstrument",
            blockType: Scratch.BlockType.COMMAND,
            text: "set instrument to [INSTRUMENT]",
            arguments: {
              INSTRUMENT: {
                type: Scratch.ArgumentType.NUMBER,
                menu: "INSTRUMENT",
                defaultValue: 1
              }
            }
          },
          {
            opcode: "midiSetInstrument",
            blockType: Scratch.BlockType.COMMAND,
            text: "set instrument to [INSTRUMENT]",
            arguments: {
              INSTRUMENT: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 1
              }
            },
            hideFromPalette: true
          },
          {
            opcode: "setTempo",
            blockType: Scratch.BlockType.COMMAND,
            text: "set tempo to [TEMPO]",
            arguments: {
              TEMPO: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 60
              }
            }
          },
          {
            opcode: "changeTempo",
            blockType: Scratch.BlockType.COMMAND,
            text: "change tempo by [TEMPO]",
            arguments: {
              TEMPO: {
                type: Scratch.ArgumentType.NUMBER,
                defaultValue: 20
              }
            }
          },
          {
            opcode: "getTempo",
            text: "tempo",
            blockType: Scratch.BlockType.REPORTER
          }
        ],
        menus: {
          DRUM: {
            acceptReporters: true,
            items: [
              {text: "(1) Snare Drum", value: 1},
              {text: "(2) Bass Drum", value: 2},
              {text: "(3) Side Stick", value: 3}
            ]
          },
          INSTRUMENT: {
            acceptReporters: true,
            items: [
              {text: "(1) Piano", value: 1},
              {text: "(2) Electric Piano", value: 2},
              {text: "(3) Organ", value: 3}
            ]
          }
        }
      };
    }
  }

  Scratch.extensions.register(new Music());
})(Scratch);