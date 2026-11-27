from datetime import timedelta
from urllib.parse import quote, urlencode

from fastapi import APIRouter, Depends, Query, Request, Response
from pymongo import ReturnDocument

from app.api.v1.ledger import (
    _request_summary,
    _settlement_capacity,
    active_members,
    idempotent_record,
    room_balances,
)
from app.core.errors import require
from app.core.security import now, uid
from app.repositories.store import public
from app.schemas.requests import PaymentAttemptCreate, ReversalDecision, Reverse, UpiProfile
from app.services.auth import current_user
from app.services.context import audit, financial_create, financial_room_lock, room_access, store
from app.services.notifications import notify_user

router = APIRouter(tags=["Payment handoff"])


async def payment_access(request, room_id, user, collection, record_id):
    await room_access(request, room_id, user)
    item = await store(request).get(collection, {"_id": record_id, "room_id": room_id})
    participants = (
        item.get("payer_id"),
        item.get("requester_id"),
        item.get("from_user_id"),
        item.get("to_user_id"),
    )
    require(user["_id"] in participants, "This payment belongs to other members", 404)
    return item


async def payment_audit(request, room_id, ids):
    logs = (
        await store(request)
        .db.audit_logs.find({"room_id": room_id, "resource_id": {"$in": ids}})
        .sort("created_at", -1)
        .limit(100)
        .to_list(100)
    )
    return [
        {
            "id": item["_id"],
            "action": item["action"],
            "created_at": item["created_at"],
            "actor_user_id": item["actor_user_id"],
        }
        for item in logs
    ]


def attempt_status(attempt, settlement=None):
    if settlement:
        return settlement["status"]
    if attempt["status"] == "initiated" and attempt["expires_at"] <= now():
        return "expired"
    return attempt["status"]


@router.get("/rooms/{room_id}/payment-requests/{request_id}")
async def request_detail(room_id: str, request_id: str, request: Request, user=Depends(current_user)):
    item = await payment_access(request, room_id, user, "payment_requests", request_id)
    db = store(request).db
    settlements = (
        await db.settlements.find({"room_id": room_id, "payment_request_id": request_id})
        .sort("created_at", -1)
        .to_list(None)
    )
    attempts = (
        await db.payment_attempts.find({"room_id": room_id, "payment_request_id": request_id})
        .sort("created_at", -1)
        .to_list(None)
    )
    by_attempt = {s.get("payment_attempt_id"): s for s in settlements}
    snapshot = await room_balances(request, room_id, user)
    result = await _request_summary(request, item)
    result.update(
        {
            "settlements": [public(s) for s in settlements],
            "attempts": [
                {**public(a), "effective_status": attempt_status(a, by_attempt.get(a["_id"]))}
                for a in attempts
            ],
            "payer_position": next(b for b in snapshot["items"] if b["user_id"] == item["payer_id"]),
            "audit_history": await payment_audit(
                request,
                room_id,
                [request_id, *[a["_id"] for a in attempts], *[s["_id"] for s in settlements]],
            ),
        }
    )
    return result


@router.get("/rooms/{room_id}/settlements/{settlement_id}")
async def settlement_detail(room_id: str, settlement_id: str, request: Request, user=Depends(current_user)):
    item = await payment_access(request, room_id, user, "settlements", settlement_id)
    db = store(request).db
    attempt = (
        await db.payment_attempts.find_one({"_id": item.get("payment_attempt_id"), "room_id": room_id})
        if item.get("payment_attempt_id")
        else None
    )
    payment_request = (
        await db.payment_requests.find_one({"_id": item.get("payment_request_id"), "room_id": room_id})
        if item.get("payment_request_id")
        else None
    )
    snapshot = await room_balances(request, room_id, user)
    return {
        **public(item),
        "attempt": public(attempt),
        "payment_request": await _request_summary(request, payment_request) if payment_request else None,
        "payer_position": next(b for b in snapshot["items"] if b["user_id"] == item["from_user_id"]),
        "recipient_position": next(b for b in snapshot["items"] if b["user_id"] == item["to_user_id"]),
        "audit_history": await payment_audit(
            request, room_id, [settlement_id, *([attempt["_id"]] if attempt else [])]
        ),
    }


@router.get("/rooms/{room_id}/payment-attempts/{attempt_id}")
async def attempt_detail(room_id: str, attempt_id: str, request: Request, user=Depends(current_user)):
    item = await payment_access(request, room_id, user, "payment_attempts", attempt_id)
    settlement = await store(request).db.settlements.find_one(
        {"room_id": room_id, "payment_attempt_id": attempt_id}
    )
    return {
        **public(item),
        "effective_status": attempt_status(item, settlement),
        "settlement": public(settlement),
        "audit_history": await payment_audit(
            request, room_id, [attempt_id, *([settlement["_id"]] if settlement else [])]
        ),
    }


@router.get("/users/me/payment-profile")
async def payment_profile(request: Request, user=Depends(current_user)):
    profile = await store(request).db.payment_profiles.find_one({"owner_user_id": user["_id"]})
    return (
        public(profile)
        if profile
        else {"upi_id": "", "account_name": user["display_name"], "verification_status": "not_configured"}
    )


@router.put("/users/me/payment-profile")
async def save_profile(body: UpiProfile, request: Request, user=Depends(current_user)):
    result = await store(request).db.payment_profiles.find_one_and_update(
        {"owner_user_id": user["_id"]},
        {
            "$set": {
                "upi_id": body.upi_id,
                "account_name": body.account_name,
                "verification_status": "owner_confirmed",
                "confirmed_at": now(),
                "updated_at": now(),
            },
            "$setOnInsert": {"_id": uid(), "created_at": now()},
        },
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    await audit(request, user, "payment_profile.update", "payment_profile", result["_id"])
    return public(result)


@router.post(
    "/rooms/{room_id}/payment-attempts", status_code=201, dependencies=[Depends(financial_room_lock)]
)
async def start_payment(
    room_id: str, body: PaymentAttemptCreate, request: Request, response: Response, user=Depends(current_user)
):
    room, _ = await room_access(request, room_id, user, write=True)
    require(body.to_user_id != user["_id"], "Choose another member", 422)
    await active_members(request, room, [user["_id"], body.to_user_id])
    data = body.model_dump()
    existing = await idempotent_record(request, "payment_attempts", room_id, user, data, response)
    if existing:
        return public(existing)
    if body.payment_request_id:
        payment_request = await store(request).get(
            "payment_requests",
            {
                "_id": body.payment_request_id,
                "room_id": room_id,
                "payer_id": user["_id"],
                "requester_id": body.to_user_id,
            },
        )
        require(
            payment_request["status"] == "accepted" and payment_request["expires_at"] > now(),
            "Accept an active request first",
            409,
        )
        summary = await _request_summary(request, payment_request)
        active_attempts = (
            await store(request)
            .db.payment_attempts.find(
                {
                    "room_id": room_id,
                    "payment_request_id": body.payment_request_id,
                    "status": "initiated",
                    "expires_at": {"$gt": now()},
                }
            )
            .to_list(None)
        )
        require(
            body.amount_paise
            <= summary["remaining_paise"] - sum(item["amount_paise"] for item in active_attempts),
            "An attempt already reserves this amount, or the amount exceeds the request",
            409,
        )
        snapshot = await room_balances(request, room_id, user)
        matched = next((item["amount_paise"] for item in snapshot["debts"] if item["from_user_id"] == user["_id"] and item["to_user_id"] == body.to_user_id), 0)
        require(
            body.amount_paise <= matched,
            "The outstanding balance changed. Review this request first.",
            409,
        )
    else:
        available = await _settlement_capacity(request, room_id, user["_id"], body.to_user_id)
        require(body.amount_paise <= available, "Payment exceeds the available outstanding balance", 422)
    profile = await store(request).db.payment_profiles.find_one(
        {"owner_user_id": body.to_user_id, "verification_status": "owner_confirmed"}
    )
    require(profile, "Ask the recipient to save and confirm their UPI ID in Payments first", 422)
    reference = "RML" + uid().upper()
    amount = f"{body.amount_paise // 100}.{body.amount_paise % 100:02d}"
    intent = "upi://pay?" + urlencode(
        {
            "pa": profile["upi_id"],
            "pn": profile["account_name"],
            "tr": reference,
            "tn": "RoomMate settlement " + reference,
            "am": amount,
            "cu": "INR",
        },
        quote_via=quote,
    )
    result, created = await financial_create(
        request,
        "payment_attempts",
        room_id,
        user,
        data,
        {
            "from_user_id": user["_id"],
            "reference": reference,
            "upi_uri": intent,
            "receiver_upi_id": profile["upi_id"],
            "receiver_name": profile["account_name"],
            "receiver_verification": "owner_confirmed",
            "verification_method": "recipient_confirmation",
            "status": "initiated",
            "expires_at": now() + timedelta(minutes=15),
        },
    )
    if created:
        await audit(request, user, "payment.initiated", "payment_attempt", result["_id"], room_id)
    else:
        response.status_code = 200
    return public(result)


@router.get("/rooms/{room_id}/payment-attempts")
async def payment_attempts(room_id: str, request: Request, user=Depends(current_user)):
    await room_access(request, room_id, user)
    return await store(request).page(
        "payment_attempts",
        {
            "room_id": room_id,
            "from_user_id": user["_id"],
            "status": "initiated",
            "expires_at": {"$gt": now()},
        },
        1,
        100,
    )


@router.post(
    "/rooms/{room_id}/payment-attempts/{attempt_id}/cancel", dependencies=[Depends(financial_room_lock)]
)
async def cancel_attempt(room_id: str, attempt_id: str, request: Request, user=Depends(current_user)):
    await room_access(request, room_id, user, write=True)
    attempt = await store(request).get(
        "payment_attempts", {"_id": attempt_id, "room_id": room_id, "from_user_id": user["_id"]}
    )
    require(
        attempt["status"] in ("initiated", "cancelled"),
        "This attempt is already submitted for confirmation",
        409,
    )
    if attempt["status"] == "cancelled":
        return public(attempt)
    require(
        not await store(request).db.settlements.find_one({"payment_attempt_id": attempt_id}),
        "Payment already submitted for recipient review",
        409,
    )
    result = await store(request).update("payment_attempts", {"_id": attempt_id}, {"status": "cancelled"})
    await audit(request, user, "payment.cancelled", "payment_attempt", attempt_id, room_id)
    await notify_user(
        request,
        attempt["to_user_id"],
        room_id,
        "payment_cancelled",
        "payment_attempt",
        attempt_id,
        "The sender cancelled an unpaid UPI attempt. No settlement was posted.",
    )
    return public(result)


@router.post(
    "/rooms/{room_id}/payment-attempts/{attempt_id}/fail", dependencies=[Depends(financial_room_lock)]
)
async def report_failure(
    room_id: str, attempt_id: str, body: Reverse, request: Request, user=Depends(current_user)
):
    await room_access(request, room_id, user, write=True)
    item = await payment_access(request, room_id, user, "payment_attempts", attempt_id)
    require(user["_id"] == item["from_user_id"], "Only the sender can report a failed attempt", 403)
    if item["status"] == "failed":
        return public(item)
    require(item["status"] == "initiated", "A submitted payment must be reviewed by the recipient", 409)
    require(
        not await store(request).db.settlements.find_one({"payment_attempt_id": attempt_id}),
        "Payment already submitted",
        409,
    )
    result = await store(request).update(
        "payment_attempts",
        {"_id": attempt_id},
        {"status": "failed", "failure_reason": body.reason, "failure_source": "sender_reported"},
    )
    await audit(request, user, "payment.failed", "payment_attempt", attempt_id, room_id)
    await notify_user(
        request,
        item["to_user_id"],
        room_id,
        "payment_failed",
        "payment_attempt",
        attempt_id,
        "A sender reported a failed UPI attempt. No settlement was posted.",
    )
    return public(result)


@router.post(
    "/rooms/{room_id}/settlements/{settlement_id}/reverse", dependencies=[Depends(financial_room_lock)]
)
async def request_reversal(
    room_id: str, settlement_id: str, body: Reverse, request: Request, user=Depends(current_user)
):
    await room_access(request, room_id, user, write=True)
    item = await payment_access(request, room_id, user, "settlements", settlement_id)
    require(item["status"] == "completed", "Only a confirmed settlement can be reversed", 409)
    previous = item.get("reversal", {})
    if previous.get("status") == "requested":
        require(
            previous["requested_by"] == user["_id"] and previous["reason"] == body.reason,
            "A reversal request is already awaiting the other member",
            409,
        )
        return public(item)
    reversal = {
        "id": uid(),
        "reason": body.reason,
        "requested_by": user["_id"],
        "requested_at": now(),
        "status": "requested",
    }
    result = await store(request).update("settlements", {"_id": settlement_id}, {"reversal": reversal})
    await audit(request, user, "settlement.reversal_requested", "settlement", settlement_id, room_id)
    other = item["to_user_id"] if user["_id"] == item["from_user_id"] else item["from_user_id"]
    await notify_user(
        request,
        other,
        room_id,
        "reversal_requested:" + reversal["id"],
        "settlement",
        settlement_id,
        "A settlement correction needs your approval. Review the reason and bank record.",
    )
    return public(result)


@router.post(
    "/rooms/{room_id}/settlements/{settlement_id}/reverse/{decision}",
    dependencies=[Depends(financial_room_lock)],
)
async def decide_reversal(
    room_id: str,
    settlement_id: str,
    decision: str,
    body: ReversalDecision,
    request: Request,
    user=Depends(current_user),
):
    await room_access(request, room_id, user, write=True)
    item = await payment_access(request, room_id, user, "settlements", settlement_id)
    require(decision in ("confirm", "reject"), "Unknown reversal action", 404)
    reversal = item.get("reversal", {})
    require(
        reversal.get("id") == body.reversal_id,
        "The correction request changed. Refresh before deciding.",
        409,
    )
    require(reversal["requested_by"] != user["_id"], "The other member must decide this correction", 403)
    target = "confirmed" if decision == "confirm" else "rejected"
    if reversal["status"] == target:
        return public(item)
    require(
        item["status"] == "completed" and reversal["status"] == "requested",
        "Correction already finalized",
        409,
    )
    updated = {**reversal, "status": target, "decided_by": user["_id"], "decided_at": now()}
    result = await store(request).db.settlements.find_one_and_update(
        {
            "_id": settlement_id,
            "status": "completed",
            "reversal.id": body.reversal_id,
            "reversal.status": "requested",
        },
        {
            "$set": {
                "reversal": updated,
                "status": "reversed" if decision == "confirm" else "completed",
                "updated_at": now(),
            },
            "$push": {"reversal_history": updated},
        },
        return_document=ReturnDocument.AFTER,
    )
    require(result, "Settlement changed. Refresh and retry.", 409)
    await audit(request, user, "settlement.reversal_" + target, "settlement", settlement_id, room_id)
    await notify_user(
        request,
        reversal["requested_by"],
        room_id,
        "reversal_" + target + ":" + body.reversal_id,
        "settlement",
        settlement_id,
        f"Your settlement correction was {target}. This does not refund a bank transfer.",
    )
    return public(result)


@router.get("/rooms/{room_id}/payment-history")
async def history(
    room_id: str,
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: str | None = Query(
        None, pattern="^(initiated|expired|failed|cancelled|pending|completed|rejected|reversed)$"
    ),
    user=Depends(current_user),
):
    await room_access(request, room_id, user)
    query = {"room_id": room_id, "$or": [{"from_user_id": user["_id"]}, {"to_user_id": user["_id"]}]}
    db = store(request).db
    settlements = await db.settlements.find(query).to_list(None)
    attempts = await db.payment_attempts.find(query).to_list(None)
    submitted = {s.get("payment_attempt_id") for s in settlements}
    rows = [{**public(s), "kind": "settlement", "effective_status": s["status"]} for s in settlements]
    rows.extend(
        {**public(a), "kind": "attempt", "effective_status": attempt_status(a)}
        for a in attempts
        if a["_id"] not in submitted
    )
    if status:
        rows = [r for r in rows if r["effective_status"] == status]
    rows.sort(key=lambda r: (r["created_at"], r["id"]), reverse=True)
    return {
        "items": rows[(page - 1) * page_size : page * page_size],
        "total": len(rows),
        "page": page,
        "page_size": page_size,
    }
