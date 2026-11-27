from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query, Request, Response
from pymongo import ReturnDocument

from app.core.errors import DomainError, require
from app.core.security import digest, now
from app.repositories.store import public
from app.schemas.requests import (
    Expense,
    PaymentRequestCreate,
    PersonalExpense,
    PersonalPatch,
    Reverse,
    Settlement,
)
from app.services.auth import current_user
from app.services.context import (
    audit,
    category_access,
    date_query,
    financial_create,
    financial_room_lock,
    request_hash,
    room_access,
    store,
    throttle,
)
from app.services.finance import balances, member_debts, split_expense
from app.services.notifications import notify_user

router = APIRouter(tags=["Ledger"])


async def active_members(request, room, ids):
    members = {m["user_id"] for m in room["members"] if m["status"] == "active"}
    require(set(ids) <= members, "Payer and participants must be active room members", 422)
    count = await store(request).db.users.count_documents(
        {"_id": {"$in": list(set(ids))}, "status": "active"}
    )
    require(count == len(set(ids)), "One or more selected accounts are disabled", 422)


async def idempotent_record(request, collection, room_id, user, data, response):
    key = request.headers.get("Idempotency-Key", "")
    require(8 <= len(key) <= 128, "Idempotency-Key header (8–128 characters) is required", 422)
    existing = await store(request).db[collection].find_one({"room_id": room_id, "idempotency_key": key})
    if existing:
        fingerprint = request_hash({"actor": user["_id"], **data})
        require(
            existing["request_hash"] == fingerprint,
            "Idempotency key already used for another request",
            409,
        )
        response.status_code = 200
        return existing
    return None


@router.post("/rooms/{room_id}/expenses", status_code=201, dependencies=[Depends(financial_room_lock)])
async def create_expense(
    room_id: str, body: Expense, request: Request, response: Response, user=Depends(current_user)
):
    room, member = await room_access(request, room_id, user, write=True)
    require(
        room["settings"]["allow_member_expenses"] or member["role"] == "room_admin",
        "This room permits only administrators to post expenses",
        403,
    )
    await active_members(request, room, [body.paid_by, *body.participants])
    await category_access(request, body.category_id, room_id)
    data = body.model_dump(mode="json")
    splits = split_expense(
        body.total_paise, body.participants, body.split_type, data["shares"], data["percentages"]
    )
    result, created = await financial_create(
        request, "expenses", room_id, user, data, {"splits": splits, "status": "posted"}
    )
    if created:
        await audit(request, user, "expense.post", "expense", result["_id"], room_id)
    else:
        response.status_code = 200
    return public(result)


@router.get("/rooms/{room_id}/expenses")
async def expenses(
    room_id: str,
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    from_date: date | None = Query(None, alias="from"),
    to_date: date | None = Query(None, alias="to"),
    category_id: str | None = None,
    paid_by: str | None = None,
    member_id: str | None = None,
    status: str | None = Query(None, pattern="^(posted|reversed)$"),
    search: str | None = Query(None, max_length=100),
    user=Depends(current_user),
):
    import re

    await room_access(request, room_id, user)
    query = {"room_id": room_id, **date_query(from_date, to_date)}
    if category_id:
        query["category_id"] = category_id
    if paid_by:
        query["paid_by"] = paid_by
    if member_id:
        query["$or"] = [{"paid_by": member_id}, {"splits.user_id": member_id}]
    if status:
        query["status"] = status
    if search:
        query["description"] = {"$regex": re.escape(search), "$options": "i"}
    return await store(request).page("expenses", query, page, page_size, "expense_date")


@router.get("/rooms/{room_id}/expenses/{expense_id}")
async def expense_detail(room_id: str, expense_id: str, request: Request, user=Depends(current_user)):
    room, _ = await room_access(request, room_id, user)
    expense = public(await store(request).get("expenses", {"_id": expense_id, "room_id": room_id}))
    members = (
        await store(request)
        .db.users.find(
            {"_id": {"$in": [member["user_id"] for member in room["members"]]}},
            {"display_name": 1},
        )
        .to_list(None)
    )
    names = {member["_id"]: member["display_name"] for member in members}
    expense["paid_by_name"] = names.get(expense["paid_by"], "Former member")
    expense["member_shares"] = [
        {**share, "display_name": names.get(share["user_id"], "Former member")} for share in expense["splits"]
    ]
    category = await store(request).db.categories.find_one(
        {"_id": expense.get("category_id"), "scope_key": room_id}
    )
    expense["category_name"] = category["name"] if category else "Uncategorized"
    expense["settlement_tracking"] = "room_level"
    expense["audit_history"] = (
        await store(request).page("audit_logs", {"room_id": room_id, "resource_id": expense_id}, 1, 100)
    )["items"]
    return expense


@router.post("/rooms/{room_id}/expenses/{expense_id}/reverse", dependencies=[Depends(financial_room_lock)])
async def reverse_expense(
    room_id: str, expense_id: str, body: Reverse, request: Request, user=Depends(current_user)
):
    _, member = await room_access(request, room_id, user, write=True)
    expense = await store(request).get("expenses", {"_id": expense_id, "room_id": room_id})
    require(
        expense["created_by"] == user["_id"] or member["role"] == "room_admin",
        "Only the creator or room administrator can reverse this expense",
        403,
    )
    if expense["status"] == "reversed":
        require(
            expense["reversal_reason"] == body.reason, "Expense already reversed for a different reason", 409
        )
        return public(expense)
    result = await store(request).db.expenses.find_one_and_update(
        {"_id": expense_id, "room_id": room_id, "status": "posted"},
        {
            "$set": {
                "status": "reversed",
                "reversed_at": now(),
                "reversal_reason": body.reason,
                "reversed_by": user["_id"],
                "updated_at": now(),
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    require(result, "Expense changed. Refresh and retry.", 409)
    await audit(request, user, "expense.reverse", "expense", expense_id, room_id, {"reason": body.reason})
    return public(result)


async def room_balances(request, room_id, user):
    room, _ = await room_access(request, room_id, user)
    expenses = (
        await store(request).db.expenses.find({"room_id": room_id, "status": "posted"}).to_list(length=None)
    )
    settlements = (
        await store(request)
        .db.settlements.find({"room_id": room_id, "status": "completed"})
        .to_list(length=None)
    )
    result = balances(room["members"], expenses, settlements)
    # Preserve the actual debtor -> expense payer relationship so a settlement
    # clears the intended member's balance instead of reassigning it to a roommate.
    debt_suggestions = member_debts(expenses, settlements)
    available_debts = await _available_transfers(request, room_id, debt_suggestions)
    return {
        "items": result,
        "debts": debt_suggestions,
        "available_debts": available_debts,
        "total_shared_paise": sum(x["total_paise"] for x in expenses),
        "reconciled": sum(x["net_paise"] for x in result) == 0,
    }


@router.get("/rooms/{room_id}/balances")
async def get_balances(room_id: str, request: Request, user=Depends(current_user)):
    return await room_balances(request, room_id, user)


@router.get("/rooms/{room_id}/balances/me")
async def my_balance(room_id: str, request: Request, user=Depends(current_user)):
    result = await room_balances(request, room_id, user)
    return next(x for x in result["items"] if x["user_id"] == user["_id"])


@router.get("/rooms/{room_id}/balances/{user_id}")
async def member_statement(
    room_id: str,
    user_id: str,
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    transaction_type: str = Query("all", pattern="^(all|expenses|payments|pending|settled|reversed)$"),
    user=Depends(current_user),
):
    room, _ = await room_access(request, room_id, user)
    require(any(member["user_id"] == user_id for member in room["members"]), "Member not found", 404)
    snapshot = await room_balances(request, room_id, user)
    member_balance = next((item for item in snapshot["items"] if item["user_id"] == user_id), None)
    require(member_balance is not None, "Member not found", 404)
    recent = await store(request).page(
        "expenses",
        {
            "room_id": room_id,
            "$or": [{"paid_by": user_id}, {"splits.user_id": user_id}],
        },
        page,
        page_size,
        "expense_date",
    )
    settlements_page = await store(request).page(
        "settlements",
        {"room_id": room_id, "$or": [{"from_user_id": user_id}, {"to_user_id": user_id}]},
        1,
        100,
    )
    all_expenses = (
        await store(request)
        .db.expenses.find({"room_id": room_id, "$or": [{"paid_by": user_id}, {"splits.user_id": user_id}]})
        .to_list(None)
    )
    all_settlements = (
        await store(request)
        .db.settlements.find(
            {"room_id": room_id, "$or": [{"from_user_id": user_id}, {"to_user_id": user_id}]}
        )
        .to_list(None)
    )
    transactions = [
        {
            **public(item),
            "kind": "expense",
            "member_share_paise": next(
                (share["share_paise"] for share in item["splits"] if share["user_id"] == user_id), 0
            ),
        }
        for item in all_expenses
        if transaction_type in ("all", "expenses")
        or (transaction_type == "reversed" and item["status"] == "reversed")
    ] + [
        {**public(item), "kind": "payment"}
        for item in all_settlements
        if transaction_type in ("all", "payments")
        or (transaction_type == "pending" and item["status"] == "pending")
        or (transaction_type == "settled" and item["status"] == "completed")
    ]
    transactions.sort(key=lambda item: (str(item["created_at"]), item["id"]), reverse=True)
    requests = (
        await store(request)
        .db.payment_requests.find(
            {
                "room_id": room_id,
                "$and": [
                    {"$or": [{"payer_id": user_id}, {"requester_id": user_id}]},
                    {"$or": [{"payer_id": user["_id"]}, {"requester_id": user["_id"]}]},
                ],
            }
        )
        .to_list(None)
    )
    return {
        "balance": member_balance,
        "owes": [item for item in snapshot["debts"] if item["from_user_id"] == user_id],
        "owed_to": [item for item in snapshot["debts"] if item["to_user_id"] == user_id],
        "expenses": recent,
        "settlements": settlements_page["items"],
        "summary": {
            "payable_paise": max(0, -member_balance["net_paise"]),
            "receivable_paise": max(0, member_balance["net_paise"]),
            "completed_paise": sum(
                item["amount_paise"] for item in all_settlements if item["status"] == "completed"
            ),
            "pending_paise": sum(
                item["amount_paise"] for item in all_settlements if item["status"] == "pending"
            ),
        },
        "payment_requests": await _request_summaries(request, requests),
        "transactions": {
            "items": transactions[(page - 1) * page_size : page * page_size],
            "page": page,
            "page_size": page_size,
            "total": len(transactions),
        },
        "allocation_policy": "net_room_balance",
    }


@router.get("/rooms/{room_id}/settlements/suggestions")
async def get_suggestions(room_id: str, request: Request, user=Depends(current_user)):
    result = await room_balances(request, room_id, user)
    return {"items": result["available_debts"]}


async def _settlement_capacity(request, room_id, from_user_id, to_user_id, skip_attempt_id=None):
    expenses = (
        await store(request).db.expenses.find({"room_id": room_id, "status": "posted"}).to_list(length=None)
    )
    completed = (
        await store(request)
        .db.settlements.find({"room_id": room_id, "status": "completed"})
        .to_list(length=None)
    )
    current = member_debts(expenses, completed)
    debt = next(
        (
            item["amount_paise"]
            for item in current
            if item["from_user_id"] == from_user_id and item["to_user_id"] == to_user_id
        ),
        0,
    )
    if not debt:
        return 0
    available = await _available_transfers(request, room_id, current, skip_attempt_id)
    return next(
        (
            item["amount_paise"]
            for item in available
            if item["from_user_id"] == from_user_id and item["to_user_id"] == to_user_id
        ),
        0,
    )


async def _available_transfers(request, room_id, transfers, skip_attempt_id=None):
    if not transfers:
        return []
    db = store(request).db
    pending = await db.settlements.find({"room_id": room_id, "status": "pending"}).to_list(length=None)
    active_requests = await db.payment_requests.find(
        {
            "room_id": room_id,
            "status": {"$in": ["requested", "accepted"]},
            "expires_at": {"$gt": now()},
        }
    ).to_list(length=None)
    paid_by_request = {}
    request_ids = [item["_id"] for item in active_requests]
    if request_ids:
        linked = await db.settlements.find(
            {"payment_request_id": {"$in": request_ids}, "status": {"$in": ["completed", "pending"]}}
        ).to_list(length=None)
        for item in linked:
            paid_by_request[item["payment_request_id"]] = (
                paid_by_request.get(item["payment_request_id"], 0) + item["amount_paise"]
            )
    reserved_by_pair = {}
    for item in pending:
        pair = (item["from_user_id"], item["to_user_id"])
        reserved_by_pair[pair] = reserved_by_pair.get(pair, 0) + item["amount_paise"]
    attempts = await db.payment_attempts.find(
        {
            "room_id": room_id,
            "status": "initiated",
            "expires_at": {"$gt": now()},
            "payment_request_id": None,
        }
    ).to_list(None)
    submitted_ids = {item.get("payment_attempt_id") for item in pending}
    for item in attempts:
        if item["_id"] == skip_attempt_id or item["_id"] in submitted_ids:
            continue
        pair = (item["from_user_id"], item["to_user_id"])
        reserved_by_pair[pair] = reserved_by_pair.get(pair, 0) + item["amount_paise"]
    for item in active_requests:
        pair = (item["payer_id"], item["requester_id"])
        remaining = max(0, item["amount_paise"] - paid_by_request.get(item["_id"], 0))
        reserved_by_pair[pair] = reserved_by_pair.get(pair, 0) + remaining
    available = []
    for item in transfers:
        amount = max(
            0,
            item["amount_paise"] - reserved_by_pair.get((item["from_user_id"], item["to_user_id"]), 0),
        )
        if amount:
            available.append({**item, "amount_paise": amount})
    return available


async def _request_paid(request, payment_request_id):
    records = (
        await store(request)
        .db.settlements.find({"payment_request_id": payment_request_id, "status": "completed"})
        .to_list(length=None)
    )
    return sum(item["amount_paise"] for item in records)


async def _request_summary(request, document):
    return (await _request_summaries(request, [document]))[0]


async def _request_summaries(request, documents):
    ids = [item.get("_id", item.get("id")) for item in documents]
    totals = {}
    if ids:
        settlements = (
            await store(request)
            .db.settlements.find({"payment_request_id": {"$in": ids}})
            .to_list(length=None)
        )
        for settlement in settlements:
            entry = totals.setdefault(settlement["payment_request_id"], {"paid": 0, "pending": 0})
            if settlement["status"] == "completed":
                entry["paid"] += settlement["amount_paise"]
            elif settlement["status"] == "pending":
                entry["pending"] += settlement["amount_paise"]
    result = []
    for document, payment_request_id in zip(documents, ids, strict=True):
        item = public(document) if "_id" in document else document.copy()
        totals_for_item = totals.get(payment_request_id, {"paid": 0, "pending": 0})
        paid, pending = totals_for_item["paid"], totals_for_item["pending"]
        item["paid_paise"] = paid
        item["pending_paise"] = pending
        item["remaining_paise"] = max(0, item["amount_paise"] - paid - pending)
        item["outstanding_paise"] = max(0, item["amount_paise"] - paid)
        item["request_reference"] = "REQ-" + payment_request_id.upper()
        if paid >= item["amount_paise"]:
            item["status"] = "completed"
        elif item["status"] in ("requested", "accepted") and item["expires_at"] <= now():
            item["status"] = "expired"
        elif item["status"] not in ("rejected", "cancelled") and paid:
            item["status"] = "partially_paid"
        result.append(item)
    return result


@router.post(
    "/rooms/{room_id}/payment-requests", status_code=201, dependencies=[Depends(financial_room_lock)]
)
async def create_payment_request(
    room_id: str,
    body: PaymentRequestCreate,
    request: Request,
    response: Response,
    user=Depends(current_user),
):
    room, _ = await room_access(request, room_id, user, write=True)
    require(body.payer_id != user["_id"], "Choose another room member", 422)
    await active_members(request, room, [user["_id"], body.payer_id])
    data = body.model_dump()
    existing = await idempotent_record(request, "payment_requests", room_id, user, data, response)
    if existing:
        return await _request_summary(request, existing)
    available = await _settlement_capacity(request, room_id, body.payer_id, user["_id"])
    require(body.amount_paise <= available, "Requested amount exceeds the outstanding balance", 422)
    result, created = await financial_create(
        request,
        "payment_requests",
        room_id,
        user,
        data,
        {
            "requester_id": user["_id"],
            "payer_id": body.payer_id,
            "status": "requested",
            "expires_at": now() + timedelta(days=7),
        },
    )
    if created:
        await audit(request, user, "payment_request.create", "payment_request", result["_id"], room_id)
        await notify_user(
            request,
            body.payer_id,
            room_id,
            "payment_requested",
            "payment_request",
            result["_id"],
            f"{user['display_name']} requested INR {body.amount_paise // 100}.{body.amount_paise % 100:02d} from you. Open the matched request to review it.",
        )
    else:
        response.status_code = 200
    return await _request_summary(request, result)


@router.get("/rooms/{room_id}/payment-requests")
async def list_payment_requests(
    room_id: str,
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    direction: str | None = Query(None, pattern="^(incoming|sent)$"),
    user=Depends(current_user),
):
    await room_access(request, room_id, user)
    result = await store(request).page(
        "payment_requests",
        {
            "room_id": room_id,
            "$or": [{"requester_id": user["_id"]}, {"payer_id": user["_id"]}],
            **({"payer_id" if direction == "incoming" else "requester_id": user["_id"]} if direction else {}),
        },
        page,
        page_size,
    )
    result["items"] = await _request_summaries(request, result["items"])
    return result


@router.post(
    "/rooms/{room_id}/payment-requests/{request_id}/{action}", dependencies=[Depends(financial_room_lock)]
)
async def transition_payment_request(
    room_id: str,
    request_id: str,
    action: str,
    request: Request,
    user=Depends(current_user),
):
    await room_access(request, room_id, user, write=True)
    item = await store(request).get("payment_requests", {"_id": request_id, "room_id": room_id})
    if action == "remind":
        require(user["_id"] == item["requester_id"], "Only the requester can send a reminder", 403)
        require(
            item["status"] in ("requested", "accepted") and item["expires_at"] > now(),
            "This request is no longer active",
            409,
        )
        summary = await _request_summary(request, item)
        require(summary["remaining_paise"] > 0, "There is no remaining payment to remind about", 409)
        await throttle(request, "payment-reminder", request_id, limit=1, seconds=3600)
        reminder_event = "payment_reminder:" + now().strftime("%Y%m%d%H")
        await notify_user(
            request,
            item["payer_id"],
            room_id,
            reminder_event,
            "payment_request",
            request_id,
            "Reminder: a roommate's payment request is waiting in Payments.",
        )
        await audit(request, user, "payment_request.remind", "payment_request", request_id, room_id)
        return summary
    actions = {"accept": "accepted", "reject": "rejected", "cancel": "cancelled"}
    require(action in actions, "Invalid payment request action", 404)
    target = actions[action]
    if action in ("accept", "reject"):
        require(user["_id"] == item["payer_id"], "Only the requested payer can respond", 403)
    else:
        require(user["_id"] == item["requester_id"], "Only the requester can cancel", 403)
    if item["status"] == target:
        return await _request_summary(request, item)
    require(
        item["status"] in (("requested",) if action in ("accept", "reject") else ("requested", "accepted")),
        "Payment request is already finalized",
        409,
    )
    require(item["expires_at"] > now(), "Payment request has expired", 409)
    if action == "cancel":
        summary = await _request_summary(request, item)
        require(summary["pending_paise"] == 0, "A payment is awaiting recipient confirmation", 409)
        attempts = await store(request).db.payment_attempts.count_documents(
            {
                "room_id": room_id,
                "payment_request_id": request_id,
                "status": "initiated",
                "expires_at": {"$gt": now()},
            }
        )
        require(not attempts, "Cancel the active UPI attempt before cancelling this request", 409)
    result = await store(request).db.payment_requests.find_one_and_update(
        {"_id": request_id, "status": item["status"]},
        {"$set": {"status": target, "updated_at": now(), "finalized_by": user["_id"]}},
        return_document=ReturnDocument.AFTER,
    )
    require(result, "Payment request changed. Refresh and retry.", 409)
    await audit(request, user, f"payment_request.{action}", "payment_request", request_id, room_id)
    other = item["requester_id"] if user["_id"] == item["payer_id"] else item["payer_id"]
    await notify_user(
        request,
        other,
        room_id,
        "request_" + target,
        "payment_request",
        request_id,
        f"Your payment request is now {target}. Review its matched payments for the current status.",
    )
    return await _request_summary(request, result)


@router.post("/rooms/{room_id}/settlements", status_code=201, dependencies=[Depends(financial_room_lock)])
async def create_settlement(
    room_id: str, body: Settlement, request: Request, response: Response, user=Depends(current_user)
):
    room, _ = await room_access(request, room_id, user, write=True)
    require(body.from_user_id != body.to_user_id, "Choose two different members", 422)
    require(user["_id"] in {body.from_user_id, body.to_user_id}, "You must be part of this settlement", 403)
    await active_members(request, room, [body.from_user_id, body.to_user_id])
    data = body.model_dump()
    # Preserve the historical idempotency fingerprint when new optional fields are absent.
    if not body.payment_attempt_id:
        data.pop("payment_attempt_id", None)
    if not body.utr:
        data.pop("utr", None)
    existing = await idempotent_record(request, "settlements", room_id, user, data, response)
    if existing:
        return public(existing)
    attempt = None
    if body.payment_attempt_id:
        attempt = await store(request).get(
            "payment_attempts", {"_id": body.payment_attempt_id, "room_id": room_id}
        )
        require(
            user["_id"] == attempt["from_user_id"] == body.from_user_id
            and attempt["to_user_id"] == body.to_user_id
            and attempt["amount_paise"] == body.amount_paise
            and attempt.get("payment_request_id") == body.payment_request_id,
            "Payment attempt does not match this exact settlement",
            422,
        )
        require(
            attempt["status"] == "initiated" and attempt["expires_at"] > now(),
            "Payment attempt is expired or already submitted",
            409,
        )
        require(
            body.payment_method == "upi" and body.utr,
            "Enter the UTR from your UPI app before recording payment",
            422,
        )
    if body.payment_request_id:
        require(
            user["_id"] == body.from_user_id,
            "The requested payer must record the payment",
            403,
        )
        payment_request = await store(request).get(
            "payment_requests",
            {"_id": body.payment_request_id, "room_id": room_id},
        )
        require(
            payment_request["payer_id"] == body.from_user_id
            and payment_request["requester_id"] == body.to_user_id,
            "Payment request does not match the settlement members",
            422,
        )
        require(
            payment_request["status"] == "accepted" and payment_request["expires_at"] > now(),
            "Accept an active payment request before recording payment",
            409,
        )
        summary = await _request_summary(request, payment_request)
        require(
            body.amount_paise <= summary["remaining_paise"],
            "Payment exceeds the request amount remaining",
            422,
        )
        snapshot = await room_balances(request, room_id, user)
        matched = next((item["amount_paise"] for item in snapshot["debts"] if item["from_user_id"] == body.from_user_id and item["to_user_id"] == body.to_user_id), 0)
        require(body.amount_paise <= matched, "The matched member balance changed. Review the current outstanding amounts.", 409)
    else:
        available = await _settlement_capacity(
            request, room_id, body.from_user_id, body.to_user_id, body.payment_attempt_id
        )
        require(body.amount_paise <= available, "Payment exceeds the outstanding balance", 422)
    extra = {"status": "pending", "verification_method": "recipient_confirmation"}
    if body.utr:
        extra["utr_hash"] = digest(body.utr.upper())
    if attempt:
        extra["reference"] = attempt["reference"]
    result, created = await financial_create(request, "settlements", room_id, user, data, extra)
    if created:
        if attempt:
            await store(request).update(
                "payment_attempts",
                {"_id": attempt["_id"]},
                {"status": "submitted", "settlement_id": result["_id"]},
            )
        await audit(request, user, "settlement.create", "settlement", result["_id"], room_id)
        await notify_user(
            request,
            body.to_user_id,
            room_id,
            "payment_pending",
            "settlement",
            result["_id"],
            "A payment was recorded. Confirm receipt after checking your bank or cash payment.",
        )
    else:
        response.status_code = 200
    return public(result)


@router.get("/rooms/{room_id}/settlements")
async def get_settlements(
    room_id: str,
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    user=Depends(current_user),
):
    await room_access(request, room_id, user)
    return await store(request).page("settlements", {"room_id": room_id}, page, page_size)


async def transition_settlement(request, room_id, settlement_id, user, action):
    await room_access(request, room_id, user, write=True)
    settlement = await store(request).get("settlements", {"_id": settlement_id, "room_id": room_id})
    if action in ("confirm", "reject"):
        require(
            user["_id"] == settlement["to_user_id"], "Only the recipient can confirm or reject receipt", 403
        )
    else:
        require(user["_id"] == settlement["from_user_id"], "Only the sender can cancel", 403)
    target = {"confirm": "completed", "reject": "rejected", "cancel": "cancelled"}[action]
    if settlement["status"] == target:
        return public(settlement)
    require(settlement["status"] == "pending", "Settlement is already finalized", 409)
    changes = {"status": target, "updated_at": now(), "finalized_by": user["_id"], "finalized_at": now()}
    if target == "completed":
        snapshot = await room_balances(request, room_id, user)
        matched = next((item["amount_paise"] for item in snapshot["debts"] if item["from_user_id"] == settlement["from_user_id"] and item["to_user_id"] == settlement["to_user_id"]), 0)
        require(
            settlement["amount_paise"] <= matched,
            "The balance changed. Reject this record and review the current balance before recording again.",
            409,
        )
        changes["completed_at"] = now()
    result = await store(request).db.settlements.find_one_and_update(
        {"_id": settlement_id, "status": "pending"}, {"$set": changes}, return_document=ReturnDocument.AFTER
    )
    require(result, "Settlement changed. Refresh and retry.", 409)
    await audit(request, user, f"settlement.{action}", "settlement", settlement_id, room_id)
    await notify_user(
        request,
        settlement["from_user_id"],
        room_id,
        f"payment_{target}",
        "settlement",
        settlement_id,
        f"Your payment record is now {target}.",
    )
    return public(result)


@router.post(
    "/rooms/{room_id}/settlements/{settlement_id}/confirm", dependencies=[Depends(financial_room_lock)]
)
async def confirm_settlement(room_id: str, settlement_id: str, request: Request, user=Depends(current_user)):
    return await transition_settlement(request, room_id, settlement_id, user, "confirm")


@router.post(
    "/rooms/{room_id}/settlements/{settlement_id}/reject", dependencies=[Depends(financial_room_lock)]
)
async def reject_settlement(room_id: str, settlement_id: str, request: Request, user=Depends(current_user)):
    return await transition_settlement(request, room_id, settlement_id, user, "reject")


@router.post(
    "/rooms/{room_id}/settlements/{settlement_id}/cancel", dependencies=[Depends(financial_room_lock)]
)
async def cancel_settlement(room_id: str, settlement_id: str, request: Request, user=Depends(current_user)):
    return await transition_settlement(request, room_id, settlement_id, user, "cancel")


@router.post("/personal/expenses", status_code=201)
async def create_personal(body: PersonalExpense, request: Request, response: Response, user=Depends(current_user)):
    await category_access(request, body.category_id, f"personal:{user['_id']}")
    data = body.model_dump(mode="json")
    key = request.headers.get("Idempotency-Key", "")
    require(not key or 8 <= len(key) <= 128, "Idempotency-Key must be 8–128 characters", 422)
    fingerprint = request_hash({"actor": user["_id"], **data})
    query = {"owner_user_id": user["_id"], "idempotency_key": key} if key else None
    result = await store(request).db.personal_expenses.find_one(query) if query else None
    created = result is None
    if result:
        require(result.get("request_hash") == fingerprint, "Idempotency key already used for another expense", 409)
        response.status_code = 200
    else:
        record = {**data, "owner_user_id": user["_id"], "status": "active"}
        if key:
            record.update({"idempotency_key": key, "request_hash": fingerprint})
        try:
            result = await store(request).insert("personal_expenses", record)
        except DomainError:
            existing = await store(request).db.personal_expenses.find_one(query) if query else None
            if not existing:
                raise
            require(existing.get("request_hash") == fingerprint, "Idempotency key already used for another expense", 409)
            result = existing
            created = False
            response.status_code = 200
    if created:
        await audit(request, user, "personal.create", "personal_expense", result["_id"])
    return public(result)


@router.get("/personal/expenses")
async def personal_expenses(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    from_date: date | None = Query(None, alias="from"),
    to_date: date | None = Query(None, alias="to"),
    category_id: str | None = None,
    search: str | None = Query(None, max_length=100),
    user=Depends(current_user),
):
    import re

    query = {"owner_user_id": user["_id"], "status": "active", **date_query(from_date, to_date)}
    if category_id:
        query["category_id"] = category_id
    if search:
        query["description"] = {"$regex": re.escape(search), "$options": "i"}
    return await store(request).page("personal_expenses", query, page, page_size, "expense_date")


@router.get("/personal/expenses/{expense_id}")
async def personal_detail(expense_id: str, request: Request, user=Depends(current_user)):
    return public(
        await store(request).get(
            "personal_expenses", {"_id": expense_id, "owner_user_id": user["_id"], "status": "active"}
        )
    )


@router.patch("/personal/expenses/{expense_id}")
async def update_personal(expense_id: str, body: PersonalPatch, request: Request, user=Depends(current_user)):
    await category_access(request, body.category_id, f"personal:{user['_id']}")
    changes = body.model_dump(mode="json", exclude_unset=True)
    require(
        all(v is not None for k, v in changes.items() if k != "category_id"), "Values cannot be null", 422
    )
    result = await store(request).update(
        "personal_expenses", {"_id": expense_id, "owner_user_id": user["_id"], "status": "active"}, changes
    )
    await audit(request, user, "personal.update", "personal_expense", expense_id)
    return public(result)


@router.delete("/personal/expenses/{expense_id}")
async def delete_personal(expense_id: str, request: Request, user=Depends(current_user)):
    await store(request).update(
        "personal_expenses",
        {"_id": expense_id, "owner_user_id": user["_id"], "status": "active"},
        {"status": "deleted"},
    )
    await audit(request, user, "personal.delete", "personal_expense", expense_id)
    return {"message": "Personal expense deleted"}
