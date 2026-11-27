const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(require.resolve("../src/balance-allocation.ts"), "utf8");
const compiled = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
const compiledModule = { exports: {} };
vm.runInNewContext(compiled, { module: compiledModule, exports: compiledModule.exports, require });
const { allocateMemberBalances } = compiledModule.exports;

test("allocates the signed-in member's payable to the actual room creditor", () => {
  const transfers = allocateMemberBalances([
    { user_id: "jana", net_paise: -2075 },
    { user_id: "siddarth", net_paise: -10575 },
    { user_id: "sriharan", net_paise: -10575 },
    { user_id: "senthil", net_paise: 23225 },
  ]);
  const janaTransfer = transfers.find(item => item.from_user_id === "jana");
  assert.equal(janaTransfer.to_user_id, "senthil");
  assert.equal(janaTransfer.amount_paise, 2075);
  assert.equal(transfers.reduce((sum, item) => sum + item.amount_paise, 0), 23225);
});

test("allocates nothing when every member is settled", () => {
  assert.equal(allocateMemberBalances([{ user_id: "a", net_paise: 0 }]).length, 0);
});
