from uuid import uuid4

from conftest import headers


def post(client, path, actor, body=None, key=None):
    return client.post(
        "/api/v1" + path, headers={**headers(actor), "Idempotency-Key": key or str(uuid4())}, json=body or {}
    )


def setup_debt(client, household):
    room, people = household
    receiver, payer, third, fourth = people
    root = f"/rooms/{room['id']}"
    invite = post(client, root + "/invitations", receiver, {"email_or_username": "outsider"}).json()
    post(client, "/invitations/accept", fourth, {"token": invite["token"]})
    expense = post(
        client,
        root + "/expenses",
        receiver,
        {
            "description": "Four member workflow fixture",
            "total_paise": 33800,
            "expense_date": "2026-11-15",
            "paid_by": receiver["user"]["id"],
            "participants": [p["user"]["id"] for p in people],
        },
    ).json()
    assert all(s["share_paise"] == 8450 for s in expense["splits"])
    saved = client.put(
        "/api/v1/users/me/payment-profile",
        headers=headers(receiver),
        json={
            "upi_id": "qa-receiver@bank",
            "account_name": "Workflow recipient",
            "confirmation": "I CONFIRM THIS IS MY UPI ID",
        },
    )
    assert saved.status_code == 200
    return root, receiver, payer, third, fourth, expense


def test_matched_request_8450_to_3450_only_after_recipient_confirmation(client, household):
    root, receiver, payer, third, _, expense = setup_debt(client, household)
    first = post(
        client,
        root + "/payment-requests",
        receiver,
        {"payer_id": payer["user"]["id"], "amount_paise": 5000, "message": "Part of shared meal"},
    ).json()
    other_request = post(
        client, root + "/payment-requests", receiver, {"payer_id": payer["user"]["id"], "amount_paise": 3450}
    ).json()
    for item in (first, other_request):
        assert post(client, root + f"/payment-requests/{item['id']}/accept", payer).status_code == 200
    attempt = post(
        client,
        root + "/payment-attempts",
        payer,
        {"to_user_id": receiver["user"]["id"], "amount_paise": 5000, "payment_request_id": first["id"]},
    ).json()
    assert attempt["upi_uri"].startswith("upi://pay?")
    request_url = "/api/v1" + root + f"/payment-requests/{first['id']}"
    assert client.get(request_url, headers=headers(third)).status_code == 404
    assert (
        client.get("/api/v1" + root + f"/payment-attempts/{attempt['id']}", headers=headers(receiver)).json()[
            "effective_status"
        ]
        == "initiated"
    )
    assert client.get(request_url, headers=headers(payer)).json()["payer_position"]["net_paise"] == -8450
    before_debts = client.get("/api/v1" + root + "/balances", headers=headers(payer)).json()["debts"]
    assert {"from_user_id": payer["user"]["id"], "to_user_id": receiver["user"]["id"], "amount_paise": 8450} in before_debts
    # A member cannot settle this exact recorded debt by paying a different roommate.
    unrelated = post(
        client,
        root + "/settlements",
        payer,
        {
            "from_user_id": payer["user"]["id"],
            "to_user_id": third["user"]["id"],
            "amount_paise": 100,
            "payment_method": "cash",
        },
    )
    assert unrelated.status_code == 422
    body = {
        "from_user_id": payer["user"]["id"],
        "to_user_id": receiver["user"]["id"],
        "amount_paise": 5000,
        "payment_method": "upi",
        "payment_attempt_id": attempt["id"],
        "payment_request_id": first["id"],
        "utr": "QA8450PAY5000",
    }
    assert (
        post(
            client, root + "/settlements", payer, {**body, "payment_request_id": other_request["id"]}
        ).status_code
        == 422
    )
    assert post(client, root + "/settlements", payer, {**body, "status": "completed"}).status_code == 422
    submitted = post(client, root + "/settlements", payer, body, "workflow-matched-utr")
    assert submitted.status_code == 201, submitted.text
    payment = submitted.json()
    assert payment["status"] == "pending"
    assert (
        post(client, root + "/settlements", payer, body, "workflow-matched-utr").json()["id"] == payment["id"]
    )
    detail = client.get(request_url, headers=headers(receiver)).json()
    assert (
        detail["paid_paise"] == 0
        and detail["pending_paise"] == 5000
        and detail["payer_position"]["net_paise"] == -8450
    )
    assert post(client, root + f"/settlements/{payment['id']}/confirm", payer).status_code == 403
    assert post(client, root + f"/settlements/{payment['id']}/confirm", receiver).status_code == 200
    for actor in (payer, receiver):
        detail = client.get(request_url, headers=headers(actor)).json()
        assert detail["status"] == "completed" and detail["paid_paise"] == 5000
        assert detail["payer_position"]["net_paise"] == -3450
        effective = client.get(
            "/api/v1" + root + f"/payment-attempts/{attempt['id']}", headers=headers(actor)
        ).json()
        assert effective["effective_status"] == "completed"
    unrelated = client.get(
        "/api/v1" + root + f"/payment-requests/{other_request['id']}", headers=headers(payer)
    ).json()
    assert unrelated["paid_paise"] == 0 and unrelated["remaining_paise"] == 3450
    balances = client.get("/api/v1" + root + "/balances", headers=headers(receiver)).json()["items"]
    debts = client.get("/api/v1" + root + "/balances", headers=headers(receiver)).json()["debts"]
    assert {"from_user_id": payer["user"]["id"], "to_user_id": receiver["user"]["id"], "amount_paise": 3450} in debts
    assert {"from_user_id": third["user"]["id"], "to_user_id": receiver["user"]["id"], "amount_paise": 8450} in debts
    assert next(x["net_paise"] for x in balances if x["user_id"] == third["user"]["id"]) == -8450
    assert sum(x["net_paise"] for x in balances) == 0
    assert (
        client.get("/api/v1" + root + "/expenses/" + expense["id"], headers=headers(payer)).json()["status"]
        == "posted"
    )


def test_two_party_reversal_restores_request_and_preserves_history(client, household):
    root, receiver, payer, third, _, _ = setup_debt(client, household)
    req = post(
        client, root + "/payment-requests", receiver, {"payer_id": payer["user"]["id"], "amount_paise": 8450}
    ).json()
    post(client, root + f"/payment-requests/{req['id']}/accept", payer)
    payment = post(
        client,
        root + "/settlements",
        payer,
        {
            "from_user_id": payer["user"]["id"],
            "to_user_id": receiver["user"]["id"],
            "amount_paise": 5000,
            "payment_request_id": req["id"],
            "payment_method": "cash",
        },
    ).json()
    path = root + f"/settlements/{payment['id']}"
    post(client, path + "/confirm", receiver)
    correction = post(
        client, path + "/reverse", receiver, {"reason": "Receipt was recorded incorrectly"}
    ).json()
    reversal_id = correction["reversal"]["id"]
    assert correction["status"] == "completed"
    assert post(client, path + "/reverse/confirm", receiver, {"reversal_id": reversal_id}).status_code == 403
    assert post(client, path + "/reverse/confirm", third, {"reversal_id": reversal_id}).status_code == 404
    assert post(client, path + "/reverse/confirm", payer, {"reversal_id": "stale-request"}).status_code == 409
    decision = post(client, path + "/reverse/confirm", payer, {"reversal_id": reversal_id})
    assert decision.status_code == 200, decision.text
    assert decision.json()["status"] == "reversed"
    assert post(client, path + "/reverse/confirm", payer, {"reversal_id": reversal_id}).status_code == 200
    detail = client.get("/api/v1" + path, headers=headers(receiver)).json()
    assert detail["completed_at"] and detail["reversal_history"][0]["status"] == "confirmed"
    assert detail["payer_position"]["net_paise"] == -8450
    assert detail["payment_request"]["remaining_paise"] == 8450
    assert {"settlement.confirm", "settlement.reversal_requested", "settlement.reversal_confirmed"} <= {
        e["action"] for e in detail["audit_history"]
    }
    history = client.get("/api/v1" + root + "/payment-history?status=reversed", headers=headers(payer)).json()
    assert history["total"] == 1 and history["items"][0]["id"] == payment["id"]


def test_failed_and_cancelled_handoffs_never_settle_debt(client, household):
    root, receiver, payer, third, _, _ = setup_debt(client, household)
    req = post(
        client, root + "/payment-requests", receiver, {"payer_id": payer["user"]["id"], "amount_paise": 5000}
    ).json()
    post(client, root + f"/payment-requests/{req['id']}/accept", payer)
    body = {"to_user_id": receiver["user"]["id"], "amount_paise": 5000, "payment_request_id": req["id"]}
    attempt = post(client, root + "/payment-attempts", payer, body).json()
    assert post(client, root + f"/payment-requests/{req['id']}/cancel", receiver).status_code == 409
    path = root + f"/payment-attempts/{attempt['id']}/fail"
    assert post(client, path, receiver, {"reason": "Not the sender"}).status_code == 403
    assert post(client, path, payer, {"reason": "UPI app reported a failure"}).json()["status"] == "failed"
    second = post(client, root + "/payment-attempts", payer, body).json()
    assert second["id"] != attempt["id"]
    post(client, root + f"/payment-attempts/{second['id']}/cancel", payer)
    assert post(client, root + f"/payment-requests/{req['id']}/cancel", receiver).status_code == 200
    for actor in (payer, receiver):
        history = client.get("/api/v1" + root + "/payment-history", headers=headers(actor)).json()
        assert {x["effective_status"] for x in history["items"]} == {"failed", "cancelled"}
    assert client.get("/api/v1" + root + "/payment-history", headers=headers(third)).json()["total"] == 0
    assert (
        client.get("/api/v1" + root + f"/payment-requests/{req['id']}", headers=headers(payer)).json()[
            "payer_position"
        ]["net_paise"]
        == -8450
    )


def test_duplicate_utr_can_be_corrected_and_retried_with_same_idempotency_key(client, household):
    root, receiver, payer, _, _, _ = setup_debt(client, household)
    first = post(
        client,
        root + "/payment-attempts",
        payer,
        {"to_user_id": receiver["user"]["id"], "amount_paise": 1000},
    ).json()
    first_body = {
        "from_user_id": payer["user"]["id"],
        "to_user_id": receiver["user"]["id"],
        "amount_paise": 1000,
        "payment_method": "upi",
        "payment_attempt_id": first["id"],
        "utr": "QADUPLICATEUTR001",
    }
    first_settlement = post(
        client, root + "/settlements", payer, first_body, "workflow-first-upi-payment"
    )
    assert first_settlement.status_code == 201, first_settlement.text

    second = post(
        client,
        root + "/payment-attempts",
        payer,
        {"to_user_id": receiver["user"]["id"], "amount_paise": 1000},
    ).json()
    second_body = {**first_body, "payment_attempt_id": second["id"]}
    duplicate = post(
        client, root + "/settlements", payer, second_body, "workflow-second-upi-payment"
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["message"] == "A record with these details already exists"

    corrected = post(
        client,
        root + "/settlements",
        payer,
        {**second_body, "utr": "QACORRECTEDUTR002"},
        "workflow-second-upi-payment",
    )
    assert corrected.status_code == 201, corrected.text
    assert corrected.json()["utr"] == "QACORRECTEDUTR002"
