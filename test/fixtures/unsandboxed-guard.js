// 演示 unsandboxed 守卫扩展：
// - 默认（unsandboxed:false）→ 抛出 "must run unsandboxed"
// - unsandboxed:true → Scratch.extensions.unsandboxed 为 true，守卫通过，正常注册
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
