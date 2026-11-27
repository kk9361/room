const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { client } = require("./load-api.cjs");

test("native API client completes household, finance, privacy, notification and session workflows", {
  skip: !process.env.MOBILE_QA_API_URL,
  timeout: 180000,
}, async () => {
  const url = new URL(process.env.MOBILE_QA_API_URL);
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname), "Integration tests require a loopback test API; production is forbidden");
  let ready;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const response = await fetch(`${url.href.replace(/\/$/, "")}/health/ready`, { signal: AbortSignal.timeout(1500) });
      if (response.ok) { ready = await response.json(); break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert.equal(ready?.status, "ready", "Start the isolated native QA backend before running this test");
  assert.match(ready.database, /^(test_|qa_)/, "Refuse to mutate any application database");
  const extra = { apiUrl: url.href, allowDevelopmentHttp: true };
  const makeClient = () => client(globalThis.fetch, {}, extra);
  const { api: admin, storage } = makeClient();
  const initial = await admin.signIn("admin", "TemporaryAdmin!123");
  assert.equal(initial.must_change_password, true);
  const owner = await admin.changePassword("TemporaryAdmin!123", "NativeQAAdmin!123");
  assert.equal(owner.must_change_password, false);
  assert.equal(await admin.restore(), true);
  assert.equal((await admin.api("/auth/me")).id, owner.id);
  assert.equal(storage.size, 1);

  const people = [];
  for (const username of ["native_bob", "native_chris"]) {
    await admin.post("/auth/register", { username, email: `${username}@example.test`, display_name: username, password: "NativeMember!123" });
    const instance = makeClient();
    const user = await instance.api.signIn(`${username}@example.test`, "NativeMember!123");
    people.push({ ...instance, user });
  }
  const [bob, chris] = people;
  const room = await admin.post("/rooms", { name: "Native QA household" });
  const root = `/rooms/${room.id}`;
  for (const person of people) {
    const invitation = await admin.post(root + "/invitations", { email_or_username: person.user.email });
    assert.equal((await person.api.post("/invitations/accept", { token: invitation.token })).id, room.id);
  }
  assert.equal((await admin.api(root + "/members")).items.length, 3);
  const category = await admin.post(root + "/categories", { name: "Native QA groceries" });
  const participants = [owner.id, bob.user.id, chris.user.id];
  const common = { expense_date: "2026-11-14", category_id: category.id, paid_by: owner.id, participants };
  const equal = await admin.post(root + "/expenses", { ...common, description: "Native equal test", total_paise: 90000, split_type: "equal" }, randomUUID());
  assert.equal(equal.splits.reduce((sum, share) => sum + share.share_paise, 0), 90000);
  const balances = (await admin.api(root + "/balances")).items;
  assert.equal(balances.find(item => item.user_id === owner.id).net_paise, 60000);
  assert.equal(balances.find(item => item.user_id === bob.user.id).net_paise, -30000);
  const statement = await admin.api(root + `/balances/${bob.user.id}`);
  assert.equal(statement.balance.net_paise, -30000);
  assert.equal(statement.owes[0].to_user_id, owner.id);
  assert.equal(statement.expenses.items.length, 1);
  assert.equal((await admin.api(root + "/settlements/suggestions")).items.length, 2);

  for (const split of [
    { split_type: "exact", total_paise: 10000, shares: participants.map((user_id, index) => ({ user_id, share_paise: [5000, 3000, 2000][index] })) },
    { split_type: "percentage", total_paise: 10001, percentages: participants.map((user_id, index) => ({ user_id, basis_points: [3333, 3333, 3334][index] })) },
  ]) {
    const expense = await admin.post(root + "/expenses", { ...common, ...split, description: "Native split test" }, randomUUID());
    assert.equal(expense.splits.reduce((sum, share) => sum + share.share_paise, 0), split.total_paise);
    await admin.post(root + `/expenses/${expense.id}/reverse`, { reason: "Native QA correction" });
  }
  const paymentRequest = await admin.post(root + "/payment-requests", {
    payer_id: bob.user.id,
    amount_paise: 10000,
    message: "Native QA shared bill",
  }, randomUUID());
  assert.equal(paymentRequest.status, "requested");
  assert.equal((await bob.api.post(root + `/payment-requests/${paymentRequest.id}/accept`, {})).status, "accepted");
  const profile = await admin.api("/users/me/payment-profile", { method: "PUT", body: JSON.stringify({ upi_id: "native-fixture@bank", account_name: "Native QA recipient", confirmation: "I CONFIRM THIS IS MY UPI ID" }) });
  assert.equal(profile.verification_status, "owner_confirmed");
  assert.ok((await bob.api.api(`/notifications?room_id=${room.id}&unread=true`)).total > 0);
  for (const [amount_paise, key] of [[4000, "native-request-part-1"], [6000, "native-request-part-2"]]) {
    const attemptBody = { to_user_id: owner.id, amount_paise, payment_request_id: paymentRequest.id };
    const attempt = await bob.api.post(root + "/payment-attempts", attemptBody, key + "-intent");
    assert.equal(new URL(attempt.upi_uri).searchParams.get("am"), (amount_paise / 100).toFixed(2));
    assert.equal((await bob.api.post(root + "/payment-attempts", attemptBody, key + "-intent")).id, attempt.id);
    const settlement = await bob.api.post(root + "/settlements", {
      from_user_id: bob.user.id,
      to_user_id: owner.id,
      amount_paise,
      payment_request_id: paymentRequest.id,
      payment_attempt_id: attempt.id,
      utr: "NATIVEUTR" + amount_paise,
    }, key);
    assert.equal((await admin.post(root + `/settlements/${settlement.id}/confirm`, {})).status, "completed");
  }
  const finishedRequest = (await admin.api(root + "/payment-requests")).items[0];
  assert.equal(finishedRequest.status, "completed");
  assert.equal(finishedRequest.paid_paise, 10000);
  for (const person of people) {
    const remaining = person.user.id === bob.user.id ? 20000 : 30000;
    const settlement = await person.api.post(root + "/settlements", { from_user_id: person.user.id, to_user_id: owner.id, amount_paise: remaining, payment_method: "upi" }, randomUUID());
    assert.equal((await admin.post(root + `/settlements/${settlement.id}/confirm`, {})).status, "completed");
  }
  assert.ok((await admin.api(root + "/balances")).items.every(item => item.net_paise === 0));
  const settlementHistory = await admin.api(root + "/settlements");
  assert.equal(settlementHistory.total, 4);
  assert.equal(settlementHistory.items.filter(item => item.payment_request_id === paymentRequest.id).length, 2);

  const privateCategory = await bob.api.post("/personal/categories", { name: "Private native category" });
  const personal = await bob.api.post("/personal/expenses", { description: "Private native expense", expense_date: "2026-11-14", amount_paise: 1700, category_id: privateCategory.id, notes: "Private QA note" });
  await assert.rejects(admin.api(`/personal/expenses/${personal.id}`), error => [403, 404].includes(error.status));
  assert.equal((await bob.api.patch(`/personal/expenses/${personal.id}`, { amount_paise: 1900 })).amount_paise, 1900);
  const analytics = await bob.api.api(root + "/reports/analytics?scope=all_my&period=monthly&anchor=2026-11-14");
  assert.equal(analytics.total_paise, 30000 + 1900);
  assert.equal(analytics.timeline.reduce((sum, x) => sum + x.amount_paise, 0), analytics.total_paise);
  const budget = await bob.api.api("/personal/budgets/2026-11", { method: "PUT", body: JSON.stringify({ limit_paise: 1800, category_limits: [{ category_id: privateCategory.id, limit_paise: 1500 }] }) });
  assert.equal(budget.over_budget, true);
  assert.equal(budget.spent_paise, 1900);
  const goal = await bob.api.post("/personal/savings-goals", { name: "Native private goal", target_paise: 10000, saved_paise: 2000 });
  assert.equal((await admin.api("/personal/savings-goals")).total, 0);
  assert.equal((await bob.api.api(`/personal/savings-goals/${goal.id}/0`, { method: "PUT", body: JSON.stringify({ name: goal.name, target_paise: 10000, saved_paise: 3000 }) })).version, 1);
  assert.ok((await admin.api(root + "/activity")).items.every(item => item.resource_id !== personal.id));
  assert.match(await bob.api.api("/personal/reports/export?from=2026-11-01&to=2026-11-30"), /Private native expense/);
  assert.equal((await bob.api.api("/personal/reports/monthly?year=2026&month=11")).total_paise, 1900);
  await bob.api.api(`/personal/expenses/${personal.id}`, { method: "DELETE" });
  await assert.rejects(bob.api.api(`/personal/expenses/${personal.id}`), error => error.status === 404);

  const monthly = await admin.api(root + "/reports/monthly?year=2026&month=11");
  assert.equal(monthly.total_paise, 90000);
  assert.equal(monthly.count, 1);
  assert.equal((await admin.api(root + "/reports/annual?year=2026")).total_paise, 90000);
  assert.match(await admin.api(root + "/reports/export?from=2026-11-01&to=2026-11-30"), /Native equal test/);
  const announcement = await bob.api.post(root + "/announcements", { title: "Native QA update", body: "Household message" });
  assert.ok((await admin.api(root + "/announcements/unread")).items.some(item => item.id === announcement.id));
  assert.ok(!(await bob.api.api(root + "/announcements/unread")).items.some(item => item.id === announcement.id));
  await admin.post(root + "/announcements/read", { announcement_ids: [announcement.id] });
  assert.ok(!(await admin.api(root + "/announcements/unread")).items.some(item => item.id === announcement.id));
  assert.ok((await chris.api.api(root + "/announcements/unread")).items.some(item => item.id === announcement.id));
  await admin.patch(root + `/announcements/${announcement.id}`, { status: "archived" });

  await admin.patch(root, { name: "Renamed native household", allow_member_expenses: false });
  assert.equal((await admin.api("/rooms")).items[0].name, "Renamed native household");
  await admin.patch(root, { status: "archived" });
  await assert.rejects(bob.api.post(root + "/expenses", { ...common, description: "Blocked archive write", total_paise: 100, split_type: "equal" }, randomUUID()), error => [403, 409].includes(error.status));
  await admin.patch(root, { status: "active", allow_member_expenses: true });
  assert.equal((await admin.patch("/users/me", { display_name: "Native QA administrator" })).display_name, "Native QA administrator");

  const adminUsers = await admin.api("/admin/users?page_size=100");
  assert.ok(adminUsers.items.some(item => item.email === "native_bob@example.test"));
  assert.equal(JSON.stringify(adminUsers).includes("password_hash"), false);
  assert.ok((await admin.api("/admin/rooms?page_size=100")).items.some(item => item.id === room.id));
  assert.ok((await admin.api("/admin/audit-logs?page_size=100")).total > 0);
  await assert.rejects(bob.api.api("/admin/users"), error => error.status === 403);
  await admin.patch(`/admin/users/${chris.user.id}/status`, { status: "disabled" });
  await assert.rejects(chris.api.api("/auth/me"), error => error.status === 401);
  await admin.patch(`/admin/users/${chris.user.id}/status`, { status: "active" });
  const restoredChris = makeClient();
  await restoredChris.api.signIn("native_chris@example.test", "NativeMember!123");
  await restoredChris.api.signOut();
  await admin.patch(`/admin/rooms/${room.id}/status`, { status: "archived" });
  await admin.patch(`/admin/rooms/${room.id}/status`, { status: "active" });

  admin.setAccess("expired-test-access");
  assert.equal((await admin.api("/auth/me")).id, owner.id);
  const cleared = await admin.post("/admin/clear-data", { confirmation: "CLEAR ALL DATA", current_password: "NativeQAAdmin!123" });
  assert.ok(cleared.total_deleted > 0);
  assert.equal(cleared.database_empty, true);
  await assert.rejects(admin.api("/auth/me"), error => error.status === 401);
  for (const person of people) {
    try { await person.api.signOut(); } catch {}
  }
  try { await admin.signOut(); } catch {}
  assert.equal(storage.size, 0);
});
