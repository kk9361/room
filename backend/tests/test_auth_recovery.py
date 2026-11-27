import pytest
from conftest import headers, login

from app.core.security import digest


def test_registration_uses_email_and_allows_shared_display_names(client):
    created = []
    for email in ("roommate.one@example.test", "roommate.two@example.test"):
        result = client.post(
            "/api/v1/auth/register",
            json={
                "email": email,
                "display_name": "Alex Morgan",
                "password": "SharedDisplayName!123",
            },
        )
        assert result.status_code == 201, result.text
        assert result.json()["email"] == email
        assert result.json()["display_name"] == "Alex Morgan"
        created.append(result.json())

    assert created[0]["username"] != created[1]["username"]
    assert (
        login(client, "roommate.one@example.test", "SharedDisplayName!123")["user"]["id"] == created[0]["id"]
    )
    assert (
        login(client, "roommate.two@example.test", "SharedDisplayName!123")["user"]["id"] == created[1]["id"]
    )
    assert (
        client.post(
            "/api/v1/auth/register",
            json={
                "email": "roommate.one@example.test",
                "display_name": "Different Name",
                "password": "SharedDisplayName!123",
            },
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/api/v1/auth/register",
            json={"display_name": "No Email", "password": "SharedDisplayName!123"},
        ).status_code
        == 422
    )


@pytest.mark.parametrize(
    "client",
    [
        {
            "smtp_host": "smtp.example.test",
            "smtp_port": 587,
            "smtp_username": "qa-mailer",
            "smtp_password": "qa-mailer-password",
            "smtp_from": "RoomMate QA <noreply@example.test>",
            "public_web_url": "https://room-room-810f.vercel.app",
        }
    ],
    indirect=True,
)
def test_recovery_is_one_time_hashes_token_and_revokes_sessions(client, monkeypatch):
    registration = client.post(
        "/api/v1/auth/register",
        json={
            "email": "recover@example.test",
            "display_name": "Recovery Member",
            "password": "OriginalPassword!123",
        },
    )
    assert registration.status_code == 201
    signed_in = login(client, "recover@example.test", "OriginalPassword!123")
    delivered = {}

    def fake_send(settings, email, token):
        from app.api.v1.auth import _recovery_link

        delivered.update(settings=settings, email=email, token=token, link=_recovery_link(settings, token))

    monkeypatch.setattr("app.api.v1.auth._send_recovery_email", fake_send)
    known = client.post("/api/v1/auth/forgot-password", json={"email": "RECOVER@example.test"})
    unknown = client.post("/api/v1/auth/forgot-password", json={"email": "unknown@example.test"})
    assert known.status_code == unknown.status_code == 202
    assert known.json() == unknown.json()
    assert delivered["email"] == "recover@example.test"
    assert delivered["settings"].public_web_url == "https://room-room-810f.vercel.app"
    assert delivered["link"].startswith("https://room-room-810f.vercel.app/reset-password#token=")
    assert "?token=" not in delivered["link"]

    token = delivered["token"]

    async def record():
        return await client.app.state.db.password_resets.find_one({"token_hash": digest(token)})

    stored = client.portal.call(record)
    assert stored and stored["token_hash"] != token
    assert (
        client.post(
            "/api/v1/auth/reset-password",
            json={"token": "not-a-valid-recovery-token-000", "new_password": "NewPassword!123"},
        ).status_code
        == 400
    )
    reset = client.post(
        "/api/v1/auth/reset-password",
        json={"token": token, "new_password": "NewPassword!123"},
    )
    assert reset.status_code == 200, reset.text
    assert client.get("/api/v1/auth/me", headers=headers(signed_in)).status_code == 401
    assert (
        client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": signed_in["refresh_token"], "client": "mobile"},
        ).status_code
        == 401
    )
    assert login(client, "recover@example.test", "NewPassword!123")["user"]["id"] == registration.json()["id"]
    assert (
        client.post(
            "/api/v1/auth/reset-password",
            json={"token": token, "new_password": "AnotherPassword!123"},
        ).status_code
        == 400
    )
