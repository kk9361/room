const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const apiConfig = require("../config/api-url");
const compile = file => ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
const source = compile(path.join(__dirname, "../src/api.ts"));
const moneyExports = {};
vm.runInNewContext(compile(path.join(__dirname, "../../../packages/api-contract/money.ts")), { exports: moneyExports, Intl });

function client(fetch = globalThis.fetch, initial = {}, extra = {}) {
  const storage = new Map(Object.entries(initial));
  const exports = {};
  const secureStore = {
    getItemAsync: async key => storage.get(key) || null,
    setItemAsync: async (key, value) => { storage.set(key, value); },
    deleteItemAsync: async key => { storage.delete(key); },
  };
  vm.runInNewContext(source, {
    exports, URL, fetch, AbortController, setTimeout, clearTimeout,
    require(name) {
      if (name === "expo-secure-store") return secureStore;
      if (name === "expo-constants") return { expoConfig: { extra } };
      if (name === "../config/api-url") return apiConfig;
      if (name === "../../../packages/api-contract/money") return moneyExports;
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  return { api: exports, storage };
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const session = (access = "test-access", refresh = "test-refresh") => ({
  access_token: access, refresh_token: refresh, user: { id: "test-user", username: "member" },
});
module.exports = { client, json, session, apiConfig };
