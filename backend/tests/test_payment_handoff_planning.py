from urllib.parse import parse_qs, urlparse
from uuid import uuid4

from conftest import headers
from test_workflows import make_expense


def post(client, path, person, body, key=None):
    return client.post(
        "/api/v1" + path, headers={**headers(person), "Idempotency-Key": key or str(uuid4())}, json=body
    )


def test_upi_attempt_exact_reference_reservations_and_recipient_confirmation(client, household):
    room, people = household
    owner, debtor, other, outsider = people
    root = f"/rooms/{room['id']}"
    make_expense(client, room, people, total_paise=90000)
    body = {"to_user_id": owner["user"]["id"], "amount_paise": 5000}
    assert post(client, root + "/payment-attempts", debtor, body).status_code == 422
    profile = client.put(
        "/api/v1/users/me/payment-profile",
        headers=headers(owner),
        json={
            "upi_id": "fixture@bank",
            "account_name": "Test recipient",
            "confirmation": "I CONFIRM THIS IS MY UPI ID",
        },
    )
    assert profile.status_code == 200, profile.text
    assert profile.json()["verification_status"] == "owner_confirmed"
    assert "upi_id" not in client.get("/api/v1/auth/me", headers=headers(owner)).json()
    created = post(client, root + "/payment-attempts", debtor, body, "upi-attempt-fixture")
    assert created.status_code == 201, created.text
    attempt = created.json()
    params = parse_qs(urlparse(attempt["upi_uri"]).query)
    assert params["am"] == ["50.00"] and params["cu"] == ["INR"]
    assert params["pa"] == ["fixture@bank"] and params["tr"] == [attempt["reference"]]
    assert attempt["verification_method"] == "recipient_confirmation"
    assert (
        post(client, root + "/payment-attempts", debtor, body, "upi-attempt-fixture").json()["id"]
        == attempt["id"]
    )
    assert client.get("/api/v1" + root + "/payment-attempts", headers=headers(other)).json()["total"] == 0
    assert client.get("/api/v1" + root + "/payment-attempts", headers=headers(outsider)).status_code == 404
    # An app launch has no financial effect, but reserves the amount against duplicate handoff.
    before = client.get("/api/v1" + root + "/balances", headers=headers(owner)).json()
    assert next(x["net_paise"] for x in before["items"] if x["user_id"] == debtor["user"]["id"]) == -30000
    assert (
        post(client, root + "/payment-attempts", debtor, {**body, "amount_paise": 30000}).status_code == 422
    )
    payment = {
        "from_user_id": debtor["user"]["id"],
        "to_user_id": owner["user"]["id"],
        "amount_paise": 5000,
        "payment_method": "upi",
        "payment_attempt_id": attempt["id"],
        "utr": "TESTUTR123456",
    }
    assert post(client, root + "/settlements", debtor, {**payment, "amount_paise": 4999}).status_code == 422
    assert post(client, root + "/settlements", other, payment).status_code == 403
    pending = post(client, root + "/settlements", debtor, payment, "upi-submit-fixture")
    assert pending.status_code == 201, pending.text
    assert pending.json()["status"] == "pending" and "utr_hash" not in pending.json()
    assert (
        post(client, root + "/settlements", debtor, payment, "upi-submit-fixture").json()["id"]
        == pending.json()["id"]
    )
    assert (
        client.get("/api/v1" + root + "/balances", headers=headers(owner)).json()["items"] == before["items"]
    )
    assert post(client, root + f"/settlements/{pending.json()['id']}/confirm", debtor, {}).status_code == 403
    assert (
        post(client, root + f"/settlements/{pending.json()['id']}/confirm", owner, {}).json()["status"]
        == "completed"
    )
    after = client.get("/api/v1" + root + "/balances", headers=headers(owner)).json()
    assert next(x["net_paise"] for x in after["items"] if x["user_id"] == debtor["user"]["id"]) == -25000
    # A reused reference/UTR cannot post another debit, even with another idempotency key.
    second = post(client, root + "/payment-attempts", debtor, body).json()
    duplicate = post(client, root + "/settlements", debtor, {**payment, "payment_attempt_id": second["id"]})
    assert duplicate.status_code == 409, duplicate.text
    assert post(client, root + f"/payment-attempts/{second['id']}/cancel", debtor, {}).status_code == 200
    notifications = client.get("/api/v1/notifications?unread=true", headers=headers(owner)).json()
    notice = notifications["items"][0]
    assert post(client, f"/notifications/{notice['id']}/read", other, {}).status_code == 404
    assert post(client, f"/notifications/{notice['id']}/read", owner, {}).json()["read"] is True


def test_request_attempt_reminder_and_expense_reversal_race(client, household):
    room, people = household
    owner, debtor = people[:2]
    root = f"/rooms/{room['id']}"
    expense = make_expense(client, room, people, total_paise=90000).json()
    request = post(
        client, root + "/payment-requests", owner, {"payer_id": debtor["user"]["id"], "amount_paise": 5000}
    ).json()
    path = root + f"/payment-requests/{request['id']}"
    assert post(client, path + "/remind", debtor, {}).status_code == 403
    assert post(client, path + "/remind", owner, {}).status_code == 200
    assert post(client, path + "/remind", owner, {}).status_code == 429
    assert post(client, path + "/accept", debtor, {}).status_code == 200
    pending = post(
        client,
        root + "/settlements",
        debtor,
        {
            "from_user_id": debtor["user"]["id"],
            "to_user_id": owner["user"]["id"],
            "amount_paise": 5000,
            "payment_request_id": request["id"],
        },
    ).json()
    assert (
        post(
            client,
            root + f"/expenses/{expense['id']}/reverse",
            owner,
            {"reason": "Correction before confirmation"},
        ).status_code
        == 200
    )
    assert post(client, root + f"/settlements/{pending['id']}/confirm", owner, {}).status_code == 409
    assert post(client, root + f"/settlements/{pending['id']}/reject", owner, {}).status_code == 200


def test_private_budget_category_limits_goal_versions_and_room_roles(client, household):
    room, people = household
    owner, debtor, _, outsider = people
    root = f"/api/v1/rooms/{room['id']}"
    category = post(client, "/personal/categories", owner, {"name": "Private saving fixture"}).json()
    personal = post(
        client,
        "/personal/expenses",
        owner,
        {
            "description": "Private spending",
            "amount_paise": 9000,
            "expense_date": "2026-11-15",
            "category_id": category["id"],
            "payment_method": "debit_card",
        },
    )
    assert personal.json()["payment_method"] == "debit_card"
    body = {"limit_paise": 8000, "category_limits": [{"category_id": category["id"], "limit_paise": 5000}]}
    budget = client.put("/api/v1/personal/budgets/2026-11", json=body, headers=headers(owner))
    assert budget.status_code == 200, budget.text
    assert budget.json()["spent_paise"] == 9000 and budget.json()["remaining_paise"] == -1000
    assert budget.json()["over_budget"] is True and budget.json()["category_limits"][0]["spent_paise"] == 9000
    assert client.get("/api/v1/personal/budgets/2026-11", headers=headers(debtor)).json()["spent_paise"] == 0
    assert (
        client.put("/api/v1/personal/budgets/2026-11", json=body, headers=headers(debtor)).status_code == 404
    )
    assert client.put(root + "/budgets/2026-11", json=body, headers=headers(owner)).status_code == 404
    assert (
        client.put(
            root + "/budgets/2026-11", json={"limit_paise": 100000}, headers=headers(debtor)
        ).status_code
        == 403
    )
    assert (
        client.put(
            root + "/budgets/2026-11", json={"limit_paise": 100000}, headers=headers(owner)
        ).status_code
        == 200
    )
    assert client.get(root + "/budgets/2026-11", headers=headers(outsider)).status_code == 404
    assert client.get("/api/v1/personal/budgets/2026-13", headers=headers(owner)).status_code == 422
    goal_body = {"name": "Emergency fund", "target_paise": 100000, "saved_paise": 25000}
    goal = post(client, "/personal/savings-goals", owner, goal_body).json()
    assert client.get("/api/v1/personal/savings-goals", headers=headers(debtor)).json()["total"] == 0
    assert (
        client.put(
            f"/api/v1/personal/savings-goals/{goal['id']}/0", json=goal_body, headers=headers(debtor)
        ).status_code
        == 409
    )
    assert (
        client.put(
            f"/api/v1/personal/savings-goals/{goal['id']}/0",
            json={**goal_body, "saved_paise": 120000},
            headers=headers(owner),
        ).status_code
        == 422
    )
    assert (
        client.put(
            f"/api/v1/personal/savings-goals/{goal['id']}/0",
            json={**goal_body, "saved_paise": 30000},
            headers=headers(owner),
        ).json()["version"]
        == 1
    )
    assert (
        client.put(
            f"/api/v1/personal/savings-goals/{goal['id']}/0", json=goal_body, headers=headers(owner)
        ).status_code
        == 409
    )
    assert (
        client.delete(f"/api/v1/personal/savings-goals/{goal['id']}", headers=headers(owner)).status_code
        == 200
    )
    assert client.get("/api/v1/personal/savings-goals", headers=headers(owner)).json()["total"] == 0
