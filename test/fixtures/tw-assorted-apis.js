// Verify all block-style features described in the TurboWarp assorted-apis docs.
// Reference: https://docs.turbowarp.org/development/extensions/assorted-apis
(function (Scratch) {
    "use strict";

    const blocksIcon = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0MCIgaGVpZ2h0PSI0MCI+PGNpcmNsZSBjeD0iMjAiIGN5PSIyMCIgcj0iMTgiIGZpbGw9IiNmZmYiLz48L3N2Zz4=";
    const dangoIcon = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABeCAYAAADc6BHlAAAAAXNSR0IArs4c6QAABItJREFUeF7tncuN2zAQhu0SctmCAuSQDnLZAlLCAjkG2BJSwF62gxwWSEG5pIQEFJYKRQ5f8+BzfLSoMfV/8yIl2/db+PrrvXUHxti3/LGJobeUndR5Sx9zRUmJWTquVCyF8a4UKOzj89Pt5em5VMxj3Idf34Pxfz5+y9nYHoQV4PR+I777ioGABM+pHQGyNYRqABjhfTAAiG0hRAH4ns8hvIIIc0RRcZUQ307Fi4btIiELQFJ8hXALevNLK9pC/N0h+CF/Amgp/s4QFECudxY+DtaAHt6/axQoAGEPz5kP1gE9vR+IguXb0tEBGCZLQ7gAGMH7jeI7Lc6GBOBB0AjIFRKJ404UKAAJgXM2dwLQdfUbA7ETAKPBAWGUIgwUYpfTUilpmCJccPsyFixTA+kOgCC8D2RKEN0AQMI//n7L1ebz+MvDpyUiostK2Be/RnhIdQDGNNHQFAC38C6MSEQMDyLYDZXqhCTFT4CYD4BUO+oCoKacXKHwomFoCOAdMe4oaCm+hTMLBPFbkj3EnwkCFJ5sWxM9xTcQZoiCWH5kgdAbwAwQsgAoRdkCkC66FUV5uIKcmhDpIa0RvH+GWpDzCDSEUbx/9DSUA3BuVbthnmtTR/J+IApKrjmX1diO10wG/ApT7psxvfP/SgDstdR8Me82IABzHTWOx+btkCHKRIpAKIA0PwoAyHIARQG0BXBJU6OIP3InxB0BQZ3oDSFx54w7JaNqxZIAKkXvemtzKQAp4b/8/BH10NfPX1PeK6XR8ZmSxo+C3CoFQeKnRI8pHoEhppOYYfuwlzQAX3iM6BAMAISIViJG3y/o/88fVDxuUlPJpMR35yANYloALcS3IDwIrJqxGgO8VywKXABcaScVfVIQpgTQWnzJSJAGYObOGgW9xJeC0AIAKwQLoEXaKeiOyPqRDRR2LZdNOmxr2tv7JaKgFYBLFGAXaL29f3YAJAijeD8AgeTEpJML048/DHXPYGAApC2dHgCCLWv7Rqo2jJJ+uNNQTwBBSoIiykJRAMh8U3ha0f1lY6tX+5lpSdGOjD6xUFjMsCQMBYCRlH7OCUUB0MXEWFAAGNWYzzkgaAQwq1phbigAXNvTIxbhGJNmAFxxYxG3LQDJNBR7OgKCoAAqclfJ0MyjKUHtccaTsgjp5JILYx4jloasoKn/T7CRwOX9pE0kZmFLzYm0o66gPgAzMfen/A2EnQGc+0ec7WgOgA/B8RZyBiEbKHVdxnFdoiACgawf2QCjsDWm2CH4RRhKRQAEsn5kAzWqMY69bNhxpaMeEGYFcNYCC3VWCDMDWALC7ACmh7ACAJuFWOpCakUsUZhXAhBEQ019yG1FWFvcEFYDAEYDsvtytbk+2ef93aO17/35XZG2RYOQFzDCacU3+wtWtyIQVgcQcwIjJuba2SFgJjGCZ/ecAysEBYBDyQZBAeAABB0XtjtSAHgALBAUAA0AGYICoAMgQVAAPADQEBQAHwAMhLsC4AVQBMHdslAA/ACyEBwAGgEy+h9WwcWav2GnESBIwIcAfJRGgKz+YST4u67/APKrBHxjStmdAAAAAElFTkSuQmCC";
    const colorIcon = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAF4AAABeCAYAAACq0qNuAAAAAXNSR0IArs4c6QAABTFJREFUeF7t3b2KFEEUBeAecBVkk8nERBSMBEGMTDcxN/IhfATDRdinMDSaV5gn8REEo40MlBqoobrmVtWtqvtzWnYzd3tmer46ffrOr7tlOz9/mbu6Y27nuhniTnKBe+Gg7ivKzmhhlxbH/X577UAT+smnD81EP3r9vLnN/d2huc2yLOYO1jdYBOdA54Ic+PwyjYUw87C6IRJ8BDuFHIFPL19ZBHUX9RtYluUCfRY84s3Cx+spLICqjeaVq4FLw3ssgAa8OrgWvOUCSMOv0KUqpTSWSFVN6fqJChLzEruivMu10QOWNny4DS18CXjTlEtONZwBv1I/U3ZTF/ZIuRe8dPpn4N2Srn1yrR0JUtUzCu+ObtXx1CJI4I/AQ6B7wkvUTi88DLo3/Cz+MLzFuNiaOizGydY+ZLXD9mRvmE4wCOgIiS+MmixT1kaI6EjwRO00XZsboKKjwffiP8C3Srzj7z1934I/TzEove75yJWzBlx8FjwiOmLVECfbom8N/pz26xfPlj/vX3IW3HQbhHGS8ciWNC7Br9DTK0daAET4xx/fnbh+33xN2S6cu+HDtaHgI8FH8Kg9Al9Me35YeS8AAnwOnhrV8KnEs+HjjXgtgCf8/d1htz/eVt+Y1QPfje6J7wVfS3neCiX8PPHD8B4LYA3fA97qehI+jI+zPxb1YwU/Al7o+rO3GrzF9GMBP4uejZYk/HTNlI4SrfRrwkuA1+omTfwJXqJmrBZAA14SvFY3pvDS9SMJrwVOpP5kHuHVakYz/VLw2ujUUwhu8BLj5yy8BXip51fwmv3eGk9HTsCj8JbgpZ6HgR/p/154L3Cq56Hge+unB94bPZ/nIeG5C8CBRwAvJd58omn1ffr3WvfX4JHAqRNsSDw0fC39FDwi+KbhqQXI4ZHR81l+M4mn6ifCo4P/F4lPF+Dq+5ee04X7tumLIptMfBC8un663Pz4dsI8/vrpjsrZgU3DB/D4E+Hjv9EXYJPwKXgJHj39m4On0ANynvj0cEdM/2bgS+C1xOddi7QAOXzYV/VXnzgnn9XEknR56bK1xCOmP4HfwT1X00p5CsqFRzn5QsL3gPdUDXW0eNUPHPwIeuvk2qo2D/wifNhZy1ehRsFnE+/R//lb+Vxec50Fl4S36v8SvNlkI4U+WzXW3Z/WTLhts/fVSIJrJF67fprw0j2vAa4NL10/1Fu1Vd+0qomuUTVaZOnPa8asZ7XBrdKvFT9sOFH68YK3AN+tH7UPxFijW5VNbP1w4U/1w039R7gnonvqZ+eD5+x4T3BUeBb9dML38RHQPesGqp+wu/S539S9P3xNnzSezVBdn2yGwUcLfFU/Yx8sjtez+odZmjoiImPcIe3n89rQaWdmuPzo+iEv3/zqnR0uf6+94UQq51N4E+f/s5rhg2Pio8In6a99n+PtL4oaHWiRUs+GjwXnZP4B/iOfpKGh8VHSnwPOjfxF1MOSuWgwPei98LDJR8BfgR9Ch5h0vGGz9C7PDlTDTnbx1961o4n/Ax61wpl+quvhPLC94KfRZ+BX/W9V+14wEugz8K741vDS6FL8LviW8JLokvBX8z5VtVjAS8NHrFGpprag2jTk642vBa6dOLJ5GumXwueABe3kk58ejRcfAup9NgpDW8BrlU1VA2pLYAUvCW4JfzF5CP1qHcWvgAuXitUGjWrhpX+mUUYga9gm4BbJ776fA+1QpzzAQe+Ae3mYJ340iha/Trw2vw6+Df3++2+AwSc1iJA3VeonWmkl7sgm7hP/wDwgcxktVR5CQAAAABJRU5ErkJggg==";

    class AssortedApisExample {
        getInfo() {
            return {
                id: 'assortedapis',
                name: 'Assorted APIs',
                color1: '#ff0000',
                color2: '#00ff00',
                color3: '#0000ff',
                docsURI: 'https://docs.turbowarp.org/development/extensions/assorted-apis',
                menuIconURI: blocksIcon,
                blockIconURI: dangoIcon,
                blocks: [
                    {
                        opcode: 'defaultIcon',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'reporter with default icon [INPUT]',
                        arguments: {
                            INPUT: {type: Scratch.ArgumentType.STRING, defaultValue: '0'}
                        }
                    },
                    {
                        opcode: 'overriddenIcon',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'command with overridden icon [INPUT]',
                        blockIconURI: colorIcon,
                        arguments: {
                            INPUT: {type: Scratch.ArgumentType.STRING, defaultValue: '0'}
                        }
                    },
                    {
                        opcode: 'inlineImage',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'some text [IMAGE] more text',
                        arguments: {
                            IMAGE: {type: Scratch.ArgumentType.IMAGE, dataURI: dangoIcon}
                        }
                    },
                    {
                        opcode: 'inlineImageFlip',
                        blockType: Scratch.BlockType.COMMAND,
                        blockIconURI: colorIcon,
                        text: 'flipped [IMAGE]',
                        arguments: {
                            IMAGE: {type: Scratch.ArgumentType.IMAGE, dataURI: dangoIcon, flipRTL: true}
                        }
                    },
                    {
                        opcode: 'monitorable',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'this block can be monitored'
                    },
                    {
                        opcode: 'unmonitorable',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'but this one can not',
                        disableMonitor: true
                    },
                    {
                        opcode: 'hidden',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'hidden from palette',
                        hideFromPalette: true
                    },
                    {
                        opcode: 'spritesOnly',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'available in ONLY sprites',
                        filter: [Scratch.TargetType.SPRITE]
                    },
                    {
                        opcode: 'stageOnly',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'available in ONLY the stage',
                        filter: [Scratch.TargetType.STAGE]
                    },
                    '---',
                    {
                        opcode: 'terminalBlock',
                        blockType: Scratch.BlockType.COMMAND,
                        isTerminal: true,
                        text: 'you can not connect under this!'
                    },
                    {
                        opcode: 'hexShape',
                        blockType: Scratch.BlockType.REPORTER,
                        blockShape: Scratch.BlockShape.HEXAGONAL,
                        text: 'hexagonal reporter'
                    },
                    {
                        opcode: 'squareShape',
                        blockType: Scratch.BlockType.BOOLEAN,
                        blockShape: Scratch.BlockShape.SQUARE,
                        text: 'square boolean'
                    },
                    {
                        opcode: 'blockColors',
                        blockType: Scratch.BlockType.COMMAND,
                        color1: '#111111',
                        color2: '#222222',
                        color3: '#333333',
                        text: 'block color override'
                    },
                    {
                        opcode: 'multiBranch',
                        blockType: Scratch.BlockType.LOOP,
                        text: 'loop [X] times',
                        branchCount: 2,
                        arguments: {
                            X: {type: Scratch.ArgumentType.NUMBER, defaultValue: 10}
                        }
                    },
                    {
                        opcode: 'loopRepeat',
                        blockType: Scratch.BlockType.LOOP,
                        text: 'loop with default icon'
                    },
                    {
                        opcode: 'branchIcon',
                        blockType: Scratch.BlockType.LOOP,
                        branchIconURI: colorIcon,
                        text: 'loop with custom branch icon'
                    },
                    {
                        opcode: 'conditional',
                        blockType: Scratch.BlockType.CONDITIONAL,
                        text: 'if [X] then',
                        arguments: {
                            X: {type: Scratch.ArgumentType.BOOLEAN, defaultValue: false}
                        }
                    },
                    {
                        opcode: 'dropAnywhere',
                        blockType: Scratch.BlockType.REPORTER,
                        allowDropAnywhere: true,
                        text: 'drop anywhere'
                    },
                    {
                        opcode: 'withMixin',
                        blockType: Scratch.BlockType.COMMAND,
                        extensions: ['scratch2_extension_placeholder_warning_mixin'],
                        text: 'with extensions mixin'
                    },
                    {
                        opcode: 'imageAlt',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'pic [PIC]',
                        arguments: {
                            PIC: {type: Scratch.ArgumentType.IMAGE, dataURI: dangoIcon, alt: 'A dango', flipRTL: true}
                        }
                    },
                    {
                        blockType: Scratch.BlockType.LABEL,
                        text: 'a label'
                    },
                    {
                        blockType: Scratch.BlockType.BUTTON,
                        text: {id: 'tw.blocks.openDocs', default: 'Open Documentation'}
                    }
                ],
                menus: {
                    MENU: {
                        acceptReporters: true,
                        items: ['item 1', 'item 2']
                    },
                    FIELD: {
                        acceptReporters: false,
                        items: ['item 1', 'item 2']
                    }
                }
            };
        }
        defaultIcon() { return 0; }
        overriddenIcon() {}
        inlineImage() { return 'example'; }
        inlineImageFlip() {}
        monitorable() { return Math.random(); }
        unmonitorable() { return Math.random(); }
        hidden() { return 'hidden'; }
        spritesOnly() {}
        stageOnly() {}
        terminalBlock() {}
        hexShape() { return 0; }
        squareShape() { return true; }
        blockColors() {}
        multiBranch(loop, times) {
            for (let i = 0; i < times; i++) {
                loop();
            }
        }
        loopRepeat() {}
        branchIcon() {}
        conditional(cond) { if (cond) { return true; } }
        dropAnywhere() { return 1; }
        withMixin() {}
        imageAlt() { return 'pic'; }
    }
    Scratch.extensions.register(new AssortedApisExample());
})(Scratch);
