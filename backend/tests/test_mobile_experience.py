from conftest import headers, login


def test_six_character_password_registration_login_and_password_change(client):
    created = client.post(
        "/api/v1/auth/register",
        json={"email": "six@example.test", "display_name": "Six", "password": "abc123"},
    )
    assert created.status_code == 201, created.text
    signed_in = login(client, "six@example.test", "abc123")
    changed = client.post(
        "/api/v1/auth/change-password",
        headers=headers(signed_in),
        json={"current_password": "abc123", "new_password": "xyz789", "client": "mobile"},
    )
    assert changed.status_code == 200, changed.text
    assert login(client, "six@example.test", "xyz789")["user"]["email"] == "six@example.test"


def test_personal_expense_idempotency_prevents_quick_add_duplicates(client, household):
    _, people = household
    actor = people[0]
    path = "/api/v1/personal/expenses"
    body = {"expense_date": "2026-11-22", "description": "Quick lunch", "amount_paise": 12345}
    key = "quick-add-expense-123"
    first = client.post(path, headers={**headers(actor), "Idempotency-Key": key}, json=body)
    replay = client.post(path, headers={**headers(actor), "Idempotency-Key": key}, json=body)
    changed = client.post(
        path,
        headers={**headers(actor), "Idempotency-Key": key},
        json={**body, "amount_paise": 23456},
    )
    assert first.status_code == 201
    assert replay.status_code == 200 and replay.json()["id"] == first.json()["id"]
    assert changed.status_code == 409


def test_room_avatar_chat_push_token_and_membership(client, household):
    room, people = household
    owner, bob, outsider = people[0], people[1], people[3]
    owner_headers, bob_headers = headers(owner), headers(bob)

    avatar = "data:image/jpeg;base64," + "A" * 256
    saved = client.put("/api/v1/users/me/avatar", headers=owner_headers, json={"avatar_data": avatar})
    assert saved.status_code == 200, saved.text
    roster = client.get(f"/api/v1/rooms/{room['id']}/members", headers=bob_headers)
    assert roster.status_code == 200
    assert next(item for item in roster.json()["items"] if item["user_id"] == owner["user"]["id"])["avatar_data"] == avatar

    sent = client.post(f"/api/v1/rooms/{room['id']}/chat", headers=owner_headers, json={"text": "Dinner is ready"})
    assert sent.status_code == 201, sent.text
    assert sent.json()["sender_name"] == "Administrator"
    assert client.get(f"/api/v1/rooms/{room['id']}/chat", headers=bob_headers).json()["items"][0]["text"] == "Dinner is ready"
    notices = client.get(f"/api/v1/notifications?room_id={room['id']}", headers=bob_headers).json()
    assert any(item["resource_type"] == "chat_message" and item["message"].endswith("Dinner is ready") for item in notices["items"])

    denied = client.get(f"/api/v1/rooms/{room['id']}/chat", headers=headers(outsider))
    assert denied.status_code == 404
    token = "ExpoPushToken[1234567890abcdefgh]"
    registered = client.post("/api/v1/notifications/push-token", headers=bob_headers, json={"expo_push_token": token})
    assert registered.status_code == 200
    removed = client.request("DELETE", "/api/v1/notifications/push-token", headers=bob_headers, json={"expo_push_token": token})
    assert removed.status_code == 200

