import asyncio
import logging
import secrets
import ssl
from datetime import timedelta
from email.message import EmailMessage
from smtplib import SMTP, SMTP_SSL

from fastapi import APIRouter, Depends, Request, Response

from app.core.errors import DomainError, require
from app.core.security import digest, now, password_hash, verify_password
from app.repositories.store import public
from app.schemas.requests import (
    Login,
    PasswordChange,
    PasswordRecoveryComplete,
    PasswordRecoveryRequest,
    Profile,
    AvatarUpdate,
    Refresh,
    Register,
)
from app.services.auth import current_user, new_session, rotate
from app.services.context import audit, store, throttle

router = APIRouter(tags=["Authentication"])
logger = logging.getLogger("roommate")
DUMMY_HASH = password_hash("not-an-actual-user-password")


def _recovery_link(settings, token: str):
    return f"{settings.public_web_url.rstrip('/')}/reset-password#token={token}"


def _send_recovery_email(settings, email: str, token: str):
    link = _recovery_link(settings, token)
    message = EmailMessage()
    message["Subject"] = "Reset your RoomMate Ledger password"
    message["From"] = settings.smtp_from
    message["To"] = email
    message.set_content(
        "A password reset was requested for your RoomMate Ledger account.\n\n"
        f"Open this one-time link within 30 minutes: {link}\n\n"
        "If you did not request this, you can ignore this email."
    )
    context = ssl.create_default_context()
    if settings.smtp_port == 465:
        connection = SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=15, context=context)
    else:
        connection = SMTP(settings.smtp_host, settings.smtp_port, timeout=15)
    with connection as server:
        if settings.smtp_port != 465:
            server.starttls(context=context)
        if settings.smtp_username:
            server.login(settings.smtp_username, settings.smtp_password.get_secret_value())
        server.send_message(message)


@router.post("/auth/register", status_code=201)
async def register(body: Register, request: Request):
    await throttle(request, "register", limit=5, seconds=300)
    data = body.model_dump(exclude={"password"})
    data["email"] = body.email
    if body.username:
        data["username"] = body.username.lower()
    else:
        # Email is the sign-in identity. Keep a unique, readable compatibility
        # username for existing room/member APIs without making users invent one.
        local_part = body.email.split("@", 1)[0].lower()
        stem = "".join(character if character.isalnum() else "_" for character in local_part)
        stem = stem.strip("_") or "member"
        stem = stem[:30]
        data["username"] = f"{stem}_{digest(body.email)[:6]}"
    user = await store(request).insert(
        "users",
        {
            **data,
            "password_hash": password_hash(body.password),
            "platform_role": "user",
            "status": "active",
            "must_change_password": False,
            "auth_version": 0,
        },
    )
    await audit(request, user, "user.register", "user", user["_id"])
    return public(user)


@router.post("/auth/login")
async def login(body: Login, request: Request, response: Response):
    await throttle(request, "login-ip", limit=30, seconds=300)
    await throttle(request, "login", body.identifier, limit=10, seconds=300)
    user = await store(request).db.users.find_one(
        {"$or": [{"username": body.identifier.lower()}, {"email": body.identifier.lower()}]}
    )
    valid = verify_password(body.password, user["password_hash"] if user else DUMMY_HASH)
    if not (valid and user and user["status"] == "active"):
        await audit(request, None, "auth.login_failed", "user", "unknown")
        raise DomainError(401, "Invalid username/email or password", "INVALID_CREDENTIALS")
    await store(request).db.users.update_one({"_id": user["_id"]}, {"$set": {"last_login_at": now()}})
    await audit(request, user, "auth.login", "user", user["_id"])
    return await new_session(request, response, user, body.device_label, body.client)


@router.post("/auth/refresh")
async def refresh(body: Refresh, request: Request, response: Response):
    await throttle(request, "refresh", limit=100, seconds=60)
    return await rotate(
        request, response, body.refresh_token or request.cookies.get("roommate_refresh"), body.client
    )


@router.post("/auth/logout")
async def logout(request: Request, response: Response, user=Depends(current_user)):
    await store(request).db.sessions.update_one(
        {"_id": request.state.session_id}, {"$set": {"revoked": True}}
    )
    settings = request.app.state.settings
    response.delete_cookie(
        "roommate_refresh",
        path="/api/v1/auth",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
    )
    await audit(request, user, "auth.logout", "user", user["_id"])
    return {"message": "Signed out"}


@router.post("/auth/change-password")
async def change_password(
    body: PasswordChange, request: Request, response: Response, user=Depends(current_user)
):
    await throttle(request, "password-change", user["_id"], limit=10, seconds=300)
    require(
        verify_password(body.current_password, user["password_hash"]), "Current password is incorrect", 422
    )
    require(body.current_password != body.new_password, "New password must be different", 422)
    db = store(request).db
    updated = await store(request).update(
        "users",
        {"_id": user["_id"], "password_hash": user["password_hash"]},
        {
            "password_hash": password_hash(body.new_password),
            "must_change_password": False,
            "auth_version": user.get("auth_version", 0) + 1,
        },
    )
    await db.sessions.update_many({"user_id": user["_id"]}, {"$set": {"revoked": True}})
    await audit(request, user, "auth.password_changed", "user", user["_id"])
    return await new_session(request, response, updated, "Password change", body.client)


@router.get("/auth/me")
@router.get("/users/me")
async def me(request: Request, user=Depends(current_user)):
    memberships = (
        await store(request)
        .db.rooms.find(
            {"members": {"$elemMatch": {"user_id": user["_id"], "status": "active"}}},
            {"name": 1, "members": 1, "status": 1},
        )
        .to_list(length=None)
    )
    return {
        **public(user),
        "memberships": [
            {
                "room_id": r["_id"],
                "name": r["name"],
                "status": r["status"],
                "role": next(m["role"] for m in r["members"] if m["user_id"] == user["_id"]),
            }
            for r in memberships
        ],
    }


@router.patch("/users/me")
async def profile(body: Profile, request: Request, user=Depends(current_user)):
    return public(await store(request).update("users", {"_id": user["_id"]}, body.model_dump()))


@router.put("/users/me/avatar")
async def update_avatar(body: AvatarUpdate, request: Request, user=Depends(current_user)):
    changes = {"avatar_data": body.avatar_data} if body.avatar_data else {"avatar_data": None}
    return public(await store(request).update("users", {"_id": user["_id"]}, changes))


@router.post("/auth/forgot-password", status_code=202)
async def forgot_password(body: PasswordRecoveryRequest, request: Request):
    settings = request.app.state.settings
    require(
        settings.email_recovery_enabled,
        "Email recovery is not configured. Contact your platform administrator.",
        503,
        "RECOVERY_DISABLED",
    )
    await throttle(request, "password-recovery-ip", limit=10, seconds=3600)
    await throttle(request, "password-recovery-email", body.email, limit=5, seconds=3600)
    user = await store(request).db.users.find_one({"email": body.email, "status": "active"})
    if user:
        raw_token = secrets.token_urlsafe(40)
        token_hash = digest(raw_token)
        expires_at = now() + timedelta(minutes=30)
        await store(request).db.password_resets.delete_many({"user_id": user["_id"]})
        await store(request).db.password_resets.insert_one(
            {
                "_id": token_hash,
                "token_hash": token_hash,
                "user_id": user["_id"],
                "created_at": now(),
                "expires_at": expires_at,
                "consumed_at": None,
            }
        )
        try:
            await asyncio.to_thread(_send_recovery_email, settings, body.email, raw_token)
        except Exception as exc:
            await store(request).db.password_resets.delete_one({"token_hash": token_hash})
            logger.warning(
                '{"event":"password_recovery_delivery_failed","error_type":"%s"}',
                type(exc).__name__,
            )
            raise DomainError(
                503, "Password recovery email could not be sent. Try again later.", "MAIL_UNAVAILABLE"
            ) from None
    return {"message": "If an active account uses that email, a reset link will arrive shortly."}


@router.post("/auth/reset-password")
async def reset_password(body: PasswordRecoveryComplete, request: Request):
    await throttle(request, "password-reset", limit=10, seconds=300)
    db = store(request).db
    token_hash = digest(body.token)
    record = await db.password_resets.find_one_and_update(
        {
            "token_hash": token_hash,
            "consumed_at": None,
            "expires_at": {"$gt": now()},
        },
        {"$set": {"consumed_at": now()}},
    )
    require(record, "This password reset link is invalid or has expired.", 400, "RESET_LINK_INVALID")
    user = await db.users.find_one({"_id": record["user_id"], "status": "active"})
    if not user:
        await db.password_resets.delete_one({"token_hash": token_hash})
        raise DomainError(400, "This password reset link is invalid or has expired.", "RESET_LINK_INVALID")
    updated = await store(request).update(
        "users",
        {"_id": user["_id"], "auth_version": user.get("auth_version", 0)},
        {
            "password_hash": password_hash(body.new_password),
            "must_change_password": False,
            "auth_version": user.get("auth_version", 0) + 1,
        },
    )
    await db.sessions.update_many({"user_id": user["_id"]}, {"$set": {"revoked": True}})
    await db.password_resets.delete_many({"user_id": user["_id"]})
    await audit(request, updated, "auth.password_reset", "user", user["_id"])
    return {"message": "Password reset. Sign in with your new password."}
