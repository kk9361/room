const DEFAULT_API_URL = "https://roommate-ledger-api.onrender.com/api/v1";

function normalizeMobileApiUrl(value, { allowHttp = false } = {}) {
  const input = (value || DEFAULT_API_URL).trim().replace(/\/+$/, "");
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Set EXPO_PUBLIC_API_URL to your HTTPS backend origin or /api/v1 base.");
  }
  if (
    !["https:", "http:"].includes(url.protocol) ||
    (url.protocol === "http:" && !allowHttp) ||
    url.username || url.password || url.search || url.hash ||
    !["", "/", "/api/v1"].includes(url.pathname) ||
    url.hostname.toLowerCase().includes("your_backend_host")
  ) {
    throw new Error("Use an HTTPS backend origin or /api/v1 base without credentials, query strings or endpoint paths.");
  }
  return `${url.origin}/api/v1`;
}

module.exports = { DEFAULT_API_URL, normalizeMobileApiUrl };
