import re

from fastapi import APIRouter, Depends, Query, Request

from app.core.errors import require
from app.core.security import now
from app.repositories.store import public
from app.schemas.requests import ChatMessageCreate
from app.services.auth import current_user
from app.services.context import audit, room_access, store, throttle
from app.services.notifications import notify_user

router = APIRouter(tags=["Room chat"])


@router.get("/rooms/{room_id}/chat")
async def chat_history(
    room_id: str,
    request: Request,
    before: str | None = None,
    page_size: int = Query(50, ge=1, le=100),
    user=Depends(current_user),
):
    await room_access(request, room_id, user)
    query = {"room_id": room_id}
    if before:
        cursor_message = await store(request).db.chat_messages.find_one({"_id": before, "room_id": room_id})
        require(cursor_message, "Chat page cursor is invalid", 400)
        query["created_at"] = {"$lt": cursor_message["created_at"]}
    total = await store(request).db.chat_messages.count_documents({"room_id": room_id})
    items = await store(request).db.chat_messages.find(query).sort("created_at", -1).limit(page_size).to_list(page_size)
    return {"items": [public(item) for item in reversed(items)], "total": total}


@router.post("/rooms/{room_id}/chat", status_code=201)
async def send_chat_message(
    room_id: str, body: ChatMessageCreate, request: Request, user=Depends(current_user)
):
    room, _ = await room_access(request, room_id, user, write=True)
    await throttle(request, "room-chat", user["_id"], limit=60, seconds=60)
    message = await store(request).insert(
        "chat_messages",
        {
            "room_id": room_id,
            "sender_user_id": user["_id"],
            "sender_name": user["display_name"],
            "text": body.text,
        },
    )
    await audit(request, user, "chat.message", "chat_message", message["_id"], room_id)
    for member in room["members"]:
        if member["status"] == "active" and member["user_id"] != user["_id"]:
            await notify_user(
                request,
                member["user_id"],
                room_id,
                "chat.message",
                "chat_message",
                message["_id"],
                f"{user['display_name']}: {body.text}",
            )
    return public(message)


@router.post("/notifications/push-token")
async def register_push_token(body: dict, request: Request, user=Depends(current_user)):
    token = body.get("expo_push_token")
    require(isinstance(token, str) and re.fullmatch(r"(?:Expo|Exponent)PushToken\[[A-Za-z0-9_-]+\]", token), "Invalid Expo push token", 422)
    await store(request).db.push_tokens.update_one(
        {"user_id": user["_id"], "expo_push_token": token},
        {"$set": {"active": True, "updated_at": now()}, "$setOnInsert": {"created_at": now()}},
        upsert=True,
    )
    return {"registered": True}


@router.delete("/notifications/push-token")
async def unregister_push_token(body: dict, request: Request, user=Depends(current_user)):
    token = body.get("expo_push_token")
    require(isinstance(token, str), "Invalid Expo push token", 422)
    await store(request).db.push_tokens.update_one(
        {"user_id": user["_id"], "expo_push_token": token},
        {"$set": {"active": False, "updated_at": now()}},
    )
    return {"registered": False}
