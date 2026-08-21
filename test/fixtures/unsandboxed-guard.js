// Demonstrates an unsandboxed-guarded extension:
// - default (unsandboxed:false) → throws "must run unsandboxed"
// - unsandboxed:true → Scratch.extensions.unsandboxed is true, the guard passes, registers normally
(function (Scratch) {
    "use strict";
    if (!Scratch.extensions.unsandboxed) {
        throw new Error("test-unsandboxed must be run unsandboxed");
    }
    class TestUnsandboxed {
        getInfo() {
            return {
                id: "testunsandboxed",
                name: "Test Unsandboxed",
                blocks: [
                    {opcode: "hello", blockType: Scratch.BlockType.COMMAND, text: "hello unsandboxed"}
                ]
            };
        }
    }
    Scratch.extensions.register(new TestUnsandboxed());
})(Scratch);
