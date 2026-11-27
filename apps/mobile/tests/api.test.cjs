const { test } = require("node:test");
const assert = require("node:assert/strict");
const { client, json, session, apiConfig } = require("./load-api.cjs");

test("phone login calls the hosted mobile endpoint and keeps only refresh credentials in secure storage", async () => {
  const calls = [];
  const { api, storage } = client(async (url, options) => {
    calls.push({ url, options });
    return json(200, url.endsWith("/auth/login") ? session() : { id: "test-user" });
  });
  assert.equal((await api.signIn("member", "test-password")).id, "test-user");
  const body = JSON.parse(calls[0].options.body);
  assert.equal(calls[0].url, apiConfig.DEFAULT_API_URL + "/auth/login");
  assert.equal(body.client, "mobile");
  assert.equal(body.device_label, "Android");
  assert.equal(storage.get("roommate-refresh"), "test-refresh");
  assert.equal(storage.size, 1);
  await api.api("/auth/me");
  assert.equal(calls[1].options.headers.Authorization, "Bearer test-access");
});

test("incorrect passwords surface the server error and do not create a stored session", async () => {
  const { api, storage } = client(async () => json(401, { error: { message: "Invalid username/email or password" } }));
  let expired = false;
  api.onUnauthorized(() => { expired = true; });
  await assert.rejects(api.signIn("member", "incorrect"), error => error.status === 401 && error.message.includes("Invalid username"));
  assert.equal(storage.size, 0);
  assert.equal(expired, false);
});

test("concurrent expired requests share one refresh rotation and retry with the new access token", async () => {
  let refreshCalls = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { api, storage } = client(async (url, options) => {
    if (url.endsWith("/auth/refresh")) {
      refreshCalls++;
      assert.equal(JSON.parse(options.body).refresh_token, "old-refresh");
      await gate;
      return json(200, session("new-access", "new-refresh"));
    }
    return options.headers.Authorization === "Bearer new-access"
      ? json(200, { items: [] }) : json(401, { error: { message: "Expired" } });
  }, { "roommate-refresh": "old-refresh" });
  api.setAccess("expired-access");
  const requests = [api.api("/rooms"), api.api("/personal/categories")];
  await new Promise(setImmediate);
  release();
  assert.equal((await Promise.all(requests)).length, 2);
  assert.equal(refreshCalls, 1);
  assert.equal(storage.get("roommate-refresh"), "new-refresh");
});

test("a revoked refresh token is removed", async () => {
  const { api, storage } = client(async () => json(401, { error: { message: "Revoked" } }), { "roommate-refresh": "revoked" });
  assert.equal(await api.restore(), false);
  assert.equal(storage.has("roommate-refresh"), false);
});

test("temporary network failure preserves a stored refresh token for retry", async () => {
  const { api, storage } = client(async () => { throw new TypeError("Network unavailable"); }, { "roommate-refresh": "valid-refresh" });
  await assert.rejects(api.restore(), error => error.status === 0);
  assert.equal(storage.get("roommate-refresh"), "valid-refresh");
});

test("an interrupted financial write is not automatically resubmitted", async () => {
  let calls = 0;
  const { api } = client(async (url, options) => {
    calls++;
    assert.equal(options.headers["Idempotency-Key"], "test-idempotency");
    throw new TypeError("Connection lost");
  });
  await assert.rejects(api.post("/rooms/test/expenses", { total_paise: 100 }, "test-idempotency"), error => error.status === 0);
  assert.equal(calls, 1);
});

test("logout clears local credentials even when the server cannot be reached", async () => {
  const { api, storage } = client(async (url, options) => {
    if (url.endsWith("/auth/logout")) throw new TypeError("Offline");
    assert.equal(options.headers.Authorization, undefined);
    return json(200, {});
  }, { "roommate-refresh": "old-refresh" });
  api.setAccess("old-access");
  await assert.rejects(api.signOut());
  assert.equal(storage.size, 0);
  await api.api("/auth/me");
});

test("field validation and CSV responses remain usable by native forms and reports", async () => {
  const { api } = client(async url => url.endsWith("/export")
    ? new Response("amount_paise\n100", { headers: { "Content-Type": "text/csv" } })
    : json(422, { error: { message: "Validation failed", details: [{ field: "body.amount_paise", message: "Must be positive" }] } }));
  await assert.rejects(api.post("/personal/expenses", {}), error => error.status === 422 && error.message === "amount_paise: Must be positive");
  assert.equal(await api.api("/rooms/test/reports/export"), "amount_paise\n100");
});
