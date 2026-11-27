from datetime import date
from uuid import uuid4
from zoneinfo import ZoneInfo

from conftest import headers

from app.core.security import now


def post(client, path, person, body):
    return client.post(
        "/api/v1" + path, headers={**headers(person), "Idempotency-Key": str(uuid4())}, json=body
    )


def test_real_payer_four_shares_and_unverified_payment(client, household):
    room, people = household
    admin, bob, chris, fourth = people
    root = f"/rooms/{room['id']}"
    invitation = post(client, root + "/invitations", admin, {"email_or_username": "outsider"}).json()
    assert post(client, "/invitations/accept", fourth, {"token": invitation["token"]}).status_code == 200
    expense = post(
        client,
        root + "/expenses",
        admin,
        {
            "description": "Four person rice",
            "total_paise": 33800,
            "expense_date": "2026-11-15",
            "paid_by": bob["user"]["id"],
            "participants": [p["user"]["id"] for p in people],
        },
    ).json()
    assert [s["share_paise"] for s in expense["splits"]] == [8450] * 4
    values = client.get("/api/v1" + root + "/balances", headers=headers(admin)).json()
    by_id = {v["user_id"]: v for v in values["items"]}
    assert by_id[bob["user"]["id"]]["net_paise"] == 25350
    assert all(by_id[p["user"]["id"]]["net_paise"] == -8450 for p in (admin, chris, fourth))
    assert sum(d["amount_paise"] for d in values["debts"]) == 25350
    detail = client.get("/api/v1" + root + "/expenses/" + expense["id"], headers=headers(chris)).json()
    assert detail["paid_by_name"] == "Bob"
    assert len(detail["member_shares"]) == 4
    assert detail["settlement_tracking"] == "room_level"
    room_snapshot = client.get("/api/v1/rooms", headers=headers(chris)).json()["items"][0]
    assert (
        next(m for m in room_snapshot["members"] if m["user_id"] == bob["user"]["id"])["display_name"]
        == "Bob"
    )
    assert all("password_hash" not in m for m in room_snapshot["members"])
    pending = post(
        client,
        root + "/settlements",
        chris,
        {
            "from_user_id": chris["user"]["id"],
            "to_user_id": bob["user"]["id"],
            "amount_paise": 1000,
            "payment_method": "upi",
            "note": "Unverified UPI record",
        },
    ).json()
    after = client.get("/api/v1" + root + "/balances", headers=headers(admin)).json()
    assert after["items"] == values["items"]
    assert post(client, root + f"/settlements/{pending['id']}/confirm", bob, {}).status_code == 200
    after = client.get("/api/v1" + root + "/balances", headers=headers(admin)).json()
    new = {v["user_id"]: v for v in after["items"]}
    assert new[chris["user"]["id"]]["net_paise"] == -7450
    assert new[admin["user"]["id"]]["net_paise"] == -8450
    assert new[fourth["user"]["id"]]["net_paise"] == -8450
    assert post(client, root + f"/settlements/{pending['id']}/confirm", bob, {}).status_code == 200
    assert (
        client.get("/api/v1" + root + "/balances", headers=headers(admin)).json()["items"] == after["items"]
    )
    assert (
        post(
            client, root + f"/expenses/{expense['id']}/reverse", admin, {"reason": "Incorrect shared entry"}
        ).status_code
        == 200
    )
    reversed_values = client.get("/api/v1" + root + "/balances", headers=headers(admin)).json()
    assert sum(v["net_paise"] for v in reversed_values["items"]) == 0
    assert reversed_values["total_shared_paise"] == 0


def test_analytics_scopes_filters_and_privacy(client, household):
    room, people = household
    admin, bob, _, outsider = people
    root = f"/rooms/{room['id']}"
    category = post(client, root + "/categories", admin, {"name": "Food"}).json()
    for day, amount, category_id in [("2026-11-15", 33800, category["id"]), ("2026-10-15", 12000, None)]:
        assert (
            post(
                client,
                root + "/expenses",
                admin,
                {
                    "description": "Real reporting fixture",
                    "total_paise": amount,
                    "expense_date": day,
                    "paid_by": bob["user"]["id"],
                    "participants": [admin["user"]["id"], bob["user"]["id"]],
                    "category_id": category_id,
                },
            ).status_code
            == 201
        )
    for person, amount in [(admin, 700), (bob, 99999)]:
        assert (
            post(
                client,
                "/personal/expenses",
                person,
                {"description": "Private", "amount_paise": amount, "expense_date": "2026-11-15"},
            ).status_code
            == 201
        )
    path = "/api/v1" + root + "/reports/analytics?anchor=2026-11-15&period=monthly"
    report = client.get(path, headers=headers(admin)).json()
    assert report["total_paise"] == 33800
    assert report["previous_total_paise"] == 12000
    assert sum(p["amount_paise"] for p in report["timeline"]) == 33800
    assert len(report["timeline"]) == 30
    assert report["by_category"][0]["amount_paise"] in (0, 33800)
    personal = client.get(path + "&scope=personal", headers=headers(admin)).json()
    assert personal["total_paise"] == 700
    assert personal["member_totals"] == []
    combined = client.get(path + "&scope=all_my", headers=headers(admin)).json()
    assert combined["total_paise"] == 16900 + 700
    member = client.get(
        path + "&scope=member&member_id=" + admin["user"]["id"], headers=headers(admin)
    ).json()
    assert member["total_paise"] == 16900
    filtered = client.get(path + "&category_id=" + category["id"], headers=headers(admin)).json()
    assert filtered["total_paise"] == 33800
    assert filtered["previous_total_paise"] == 0
    custom = client.get(
        "/api/v1" + root + "/reports/analytics?anchor=2026-11-15&period=custom&from=2026-11-16&to=2026-11-18",
        headers=headers(admin),
    ).json()
    assert custom["total_paise"] == 0
    assert len(custom["timeline"]) == 3
    assert client.get(path, headers=headers(outsider)).status_code == 404
    second = post(client, "/rooms", admin, {"name": "Independent room"}).json()
    second_report = client.get(
        f"/api/v1/rooms/{second['id']}/reports/analytics?anchor=2026-11-15", headers=headers(admin)
    ).json()
    assert second_report["total_paise"] == 0


def test_statement_filters_and_room_lease(client, household):
    room, people = household
    admin, bob = people[:2]
    root = f"/rooms/{room['id']}"
    body = {
        "description": "Statement fixture",
        "total_paise": 2000,
        "expense_date": "2026-11-15",
        "paid_by": admin["user"]["id"],
        "participants": [admin["user"]["id"], bob["user"]["id"]],
    }
    expense = post(client, root + "/expenses", admin, body).json()
    statement = client.get(
        "/api/v1" + root + "/balances/" + bob["user"]["id"] + "?transaction_type=expenses",
        headers=headers(admin),
    ).json()
    assert statement["transactions"]["items"][0]["member_share_paise"] == 1000
    assert statement["summary"]["payable_paise"] == 1000
    assert (
        post(
            client, root + f"/expenses/{expense['id']}/reverse", admin, {"reason": "History preserved"}
        ).status_code
        == 200
    )
    statement = client.get(
        "/api/v1" + root + "/balances/" + bob["user"]["id"] + "?transaction_type=reversed",
        headers=headers(admin),
    ).json()
    assert statement["transactions"]["total"] == 1
    assert statement["summary"]["payable_paise"] == 0


def test_settlement_previous_period_and_own_payment_scope(client, household):
    from test_workflows import make_expense

    room, people = household
    owner, bob, chris = people[:3]
    today = now().astimezone(ZoneInfo(room["timezone"])).date()
    make_expense(client, room, people, expense_date=today.isoformat())
    root = f"/rooms/{room['id']}"
    for person, amount in [(bob, 1000), (chris, 2000)]:
        pending = post(
            client,
            root + "/settlements",
            person,
            {"from_user_id": person["user"]["id"], "to_user_id": owner["user"]["id"], "amount_paise": amount},
        ).json()
        assert post(client, root + f"/settlements/{pending['id']}/confirm", owner, {}).status_code == 200
    path = "/api/v1" + root + f"/reports/analytics?period=monthly&anchor={today.isoformat()}"
    room_report = client.get(path, headers=headers(owner)).json()
    my_report = client.get(path + "&scope=all_my", headers=headers(bob)).json()
    assert room_report["settlements"]["completed_paise"] == 3000
    assert my_report["settlements"]["completed_paise"] == 1000
    next_month = date(today.year + today.month // 12, today.month % 12 + 1, 1)
    future = client.get(
        "/api/v1"
        + root
        + f"/reports/analytics?scope=settlements&period=monthly&anchor={next_month.isoformat()}",
        headers=headers(owner),
    ).json()
    assert future["total_paise"] == 0 and future["previous_total_paise"] == 3000
    private_csv = client.get(f"/api/v1/personal/reports/export?from={today}&to={today}", headers=headers(bob))
    assert private_csv.status_code == 200 and "Groceries" not in private_csv.text
