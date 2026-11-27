const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DEFAULT_API_URL, normalizeMobileApiUrl } = require("./api-url");

test("an unconfigured phone uses the actual hosted API", () => {
  assert.equal(normalizeMobileApiUrl(), "https://roommate-ledger-api.onrender.com/api/v1");
  assert.equal(normalizeMobileApiUrl(""), DEFAULT_API_URL);
});

test("backend origins and versioned bases resolve to the same endpoints", () => {
  for (const input of [
    "https://roommate-ledger-api.onrender.com",
    "https://roommate-ledger-api.onrender.com/",
    " https://roommate-ledger-api.onrender.com/api/v1/// ",
  ]) assert.equal(normalizeMobileApiUrl(input), DEFAULT_API_URL);
});

for (const input of [
  "http://10.0.2.2:8000/api/v1",
  "/api/v1",
  "mongodb+srv://user:password@cluster.mongodb.net/",
  "https://username:password@backend.example/api/v1",
  "https://backend.example/api/v1?token=private",
  "https://backend.example/api/v1#private",
  "https://backend.example/api/v1/auth/login",
  "https://YOUR_BACKEND_HOST/api/v1",
]) {
  test(`reject invalid or unsafe phone API configuration: ${input.replace(/password|private/g, "redacted")}`, () => {
    assert.throws(() => normalizeMobileApiUrl(input));
  });
}

test("HTTP development requires an explicit opt-in", () => {
  assert.equal(normalizeMobileApiUrl("http://10.0.2.2:8000", { allowHttp: true }), "http://10.0.2.2:8000/api/v1");
});
