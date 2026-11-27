from fastapi import APIRouter, Depends, Query, Request

from app.repositories.store import public
from app.services.auth import current_user
from app.services.context import room_access, store

router = APIRouter(tags=["Activity"])


@router.get("/notifications")
async def notifications(
    request: Request,
    room_id: str | None = None,
    unread: bool = False,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    user=Depends(current_user),
):
    query = {"user_id": user["_id"]}
    if room_id:
        await room_access(request, room_id, user)
        query["room_id"] = room_id
    if unread:
        query["read"] = False
    return await store(request).page("notifications", query, page, page_size)


@router.post("/notifications/{notification_id}/read")
async def read_notification(notification_id: str, request: Request, user=Depends(current_user)):
    result = await store(request).update(
        "notifications", {"_id": notification_id, "user_id": user["_id"]}, {"read": True}
    )
    return public(result)


@router.get("/rooms/{room_id}/activity")
async def activity(
    room_id: str,
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    user=Depends(current_user),
):
    await room_access(request, room_id, user)
    logs = (
        await store(request)
        .db.audit_logs.find(
            {
                "$or": [
                    {"room_id": room_id},
                    {"room_id": None, "actor_user_id": user["_id"], "resource_type": "personal_expense"},
                ]
            }
        )
        .sort([("created_at", -1), ("_id", -1)])
        .to_list(None)
    )
    events = []
    for item in logs:
        kind, resource_id = item["resource_type"], item["resource_id"]
        if kind in ("payment_request", "payment_attempt"):
            collection = "payment_requests" if kind == "payment_request" else "payment_attempts"
            payment = await store(request).db[collection].find_one({"_id": resource_id, "room_id": room_id})
            if not payment or user["_id"] not in (
                payment.get("payer_id"),
                payment.get("requester_id"),
                payment.get("from_user_id"),
                payment.get("to_user_id"),
            ):
                continue
        if kind == "personal_expense":
            private = await store(request).db.personal_expenses.find_one(
                {"_id": resource_id, "owner_user_id": user["_id"], "status": "active"}
            )
            if not private:
                continue
        event = public(item)
        event.pop("metadata_safe", None)
        event["target"] = {
            "expense": "expense",
            "personal_expense": "personal",
            "settlement": "payments",
            "payment_request": "payments",
            "payment_attempt": "payments",
            "announcement": "announcements",
        }.get(kind, "rooms")
        events.append(event)
    return {
        "items": events[(page - 1) * page_size : page * page_size],
        "page": page,
        "page_size": page_size,
        "total": len(events),
    }
