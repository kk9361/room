from conftest import headers
from test_workflows import make_expense


def request_payment(client, room, creditor, payer, amount, key):
    return client.post(
        f"/api/v1/rooms/{room['id']}/payment-requests",
        json={"payer_id": payer["user"]["id"], "amount_paise": amount, "message": "Please settle"},
        headers={**headers(creditor), "Idempotency-Key": key},
    )


def test_payment_request_accept_partial_payments_and_history(client, household):
    room, people = household
    owner, debtor = people[0], people[1]
    make_expense(client, room, people, total_paise=90000)
    root = f"/api/v1/rooms/{room['id']}"

    created = request_payment(client, room, owner, debtor, 20000, "pay-request-001")
    assert created.status_code == 201, created.text
    request_id = created.json()["id"]
    assert created.json()["status"] == "requested"
    assert created.json()["remaining_paise"] == 20000
    repeated = request_payment(client, room, owner, debtor, 20000, "pay-request-001")
    assert repeated.status_code == 200 and repeated.json()["id"] == request_id
    conflicting = request_payment(client, room, owner, debtor, 10000, "pay-request-001")
    assert conflicting.status_code == 409

    # Requests reserve the requested debt so duplicate requests cannot exceed it.
    overbooked = request_payment(client, room, owner, debtor, 20000, "pay-request-002")
    assert overbooked.status_code == 422

    listed = client.get(root + "/payment-requests", headers=headers(debtor)).json()
    assert listed["total"] == 1 and listed["items"][0]["id"] == request_id
    assert client.get(root + "/payment-requests", headers=headers(people[3])).status_code == 404

    assert (
        client.post(root + f"/payment-requests/{request_id}/accept", headers=headers(debtor)).json()["status"]
        == "accepted"
    )
    partial = client.post(
        root + "/settlements",
        json={
            "from_user_id": debtor["user"]["id"],
            "to_user_id": owner["user"]["id"],
            "amount_paise": 8000,
            "payment_request_id": request_id,
        },
        headers={**headers(debtor), "Idempotency-Key": "request-payment-001"},
    )
    assert partial.status_code == 201, partial.text
    assert (
        client.get(root + "/payment-requests", headers=headers(owner)).json()["items"][0]["remaining_paise"]
        == 12000
    )
    before_confirmation = client.get(root + "/balances", headers=headers(owner)).json()
    assert (
        next(item for item in before_confirmation["items"] if item["user_id"] == debtor["user"]["id"])[
            "net_paise"
        ]
        == -30000
    )
    assert (
        client.post(root + f"/settlements/{partial.json()['id']}/confirm", headers=headers(owner)).status_code
        == 200
    )
    partial_status = client.get(root + "/payment-requests", headers=headers(owner)).json()["items"][0]
    assert partial_status["status"] == "partially_paid"
    assert partial_status["paid_paise"] == 8000
    assert partial_status["remaining_paise"] == 12000

    final = client.post(
        root + "/settlements",
        json={
            "from_user_id": debtor["user"]["id"],
            "to_user_id": owner["user"]["id"],
            "amount_paise": 12000,
            "payment_request_id": request_id,
        },
        headers={**headers(debtor), "Idempotency-Key": "request-payment-002"},
    )
    assert final.status_code == 201, final.text
    assert (
        client.post(root + f"/settlements/{final.json()['id']}/confirm", headers=headers(owner)).status_code
        == 200
    )
    finished = client.get(root + "/payment-requests", headers=headers(owner)).json()["items"][0]
    assert finished["status"] == "completed"
    assert finished["paid_paise"] == 20000
    assert finished["remaining_paise"] == 0

    statement = client.get(root + f"/balances/{debtor['user']['id']}", headers=headers(owner))
    assert statement.status_code == 200
    assert statement.json()["balance"]["net_paise"] == -10000
    assert statement.json()["owes"][0]["to_user_id"] == owner["user"]["id"]
    assert statement.json()["settlements"]


def test_payment_request_reject_cancel_and_requester_authorization(client, household):
    room, people = household
    owner, debtor = people[0], people[1]
    make_expense(client, room, people)
    root = f"/api/v1/rooms/{room['id']}"
    created = request_payment(client, room, owner, debtor, 30000, "pay-request-003")
    request_id = created.json()["id"]
    assert (
        client.post(root + f"/payment-requests/{request_id}/accept", headers=headers(owner)).status_code
        == 403
    )
    assert (
        client.post(root + f"/payment-requests/{request_id}/reject", headers=headers(debtor)).json()["status"]
        == "rejected"
    )

    replacement = request_payment(client, room, owner, debtor, 30000, "pay-request-004")
    assert replacement.status_code == 201
    assert (
        client.post(
            root + f"/payment-requests/{replacement.json()['id']}/cancel", headers=headers(owner)
        ).json()["status"]
        == "cancelled"
    )


def test_settlements_cannot_exceed_available_debt(client, household):
    room, people = household
    owner, debtor = people[0], people[1]
    make_expense(client, room, people)
    root = f"/api/v1/rooms/{room['id']}"
    body = {
        "from_user_id": debtor["user"]["id"],
        "to_user_id": owner["user"]["id"],
        "amount_paise": 30001,
    }
    assert (
        client.post(
            root + "/settlements",
            json=body,
            headers={**headers(debtor), "Idempotency-Key": "settle-too-much"},
        ).status_code
        == 422
    )
    body["amount_paise"] = 30000
    assert (
        client.post(
            root + "/settlements", json=body, headers={**headers(debtor), "Idempotency-Key": "settle-exact"}
        ).status_code
        == 201
    )
    assert (
        client.post(
            root + "/settlements", json=body, headers={**headers(debtor), "Idempotency-Key": "settle-again"}
        ).status_code
        == 422
    )
