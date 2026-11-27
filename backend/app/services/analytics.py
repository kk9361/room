"""Report amounts are integer paise; chart geometry belongs in the clients."""

import calendar
from collections import defaultdict
from datetime import UTC, date, timedelta
from zoneinfo import ZoneInfo

from app.core.errors import require
from app.services.context import date_query, store
from app.services.finance import balances


def period_bounds(period, anchor, start=None, end=None):
    if period == "custom":
        require(start is not None and end is not None, "Choose a start and end date", 422)
    elif period == "daily":
        start = end = anchor
    elif period == "weekly":
        start = anchor - timedelta(days=anchor.weekday())
        end = start + timedelta(days=6)
    elif period in ("monthly", "quarterly", "yearly"):
        month = (
            1
            if period == "yearly"
            else ((anchor.month - 1) // 3 * 3 + 1 if period == "quarterly" else anchor.month)
        )
        last_month = 12 if period == "yearly" else month + (2 if period == "quarterly" else 0)
        start = date(anchor.year, month, 1)
        end = date(anchor.year, last_month, calendar.monthrange(anchor.year, last_month)[1])
    else:
        require(False, "Unknown report period", 422)
    require(start <= end and (end - start).days <= 731, "Choose a valid range of at most two years", 422)
    return start, end


async def analytics(request, user, room, scope, period, anchor, start, end, category_id, member_id):
    start, end = period_bounds(period, anchor, start, end)
    previous_end = start - timedelta(days=1)
    previous_start = (
        (previous_end - (end - start)) if period == "custom" else period_bounds(period, previous_end)[0]
    )
    owner_id = user["_id"]
    require(scope in ("personal", "all_my") or room is not None, "Choose a household", 422)
    selected_id = member_id if scope == "member" else owner_id
    if scope == "member":
        require(
            selected_id and any(m["user_id"] == selected_id for m in room["members"]),
            "Choose a household member",
            422,
        )
    shared = []
    if room and scope != "personal":
        query = {"room_id": room["_id"], "status": "posted", **date_query(previous_start, end)}
        if category_id:
            query["category_id"] = category_id
        shared = await store(request).db.expenses.find(query).to_list(None)
    personal = []
    if scope in ("personal", "all_my"):
        query = {"owner_user_id": owner_id, "status": "active", **date_query(previous_start, end)}
        if category_id:
            query["category_id"] = category_id
        personal = await store(request).db.personal_expenses.find(query).to_list(None)
    scopes = [room["_id"]] if room else []
    if scope in ("personal", "all_my"):
        scopes.append(f"personal:{owner_id}")
    category_names = {
        c["_id"]: c["name"]
        for c in await store(request).db.categories.find({"scope_key": {"$in": scopes}}).to_list(None)
    }
    entries = []
    for item in shared:
        amount = item["total_paise"]
        if scope in ("all_my", "member"):
            amount = next((s["share_paise"] for s in item["splits"] if s["user_id"] == selected_id), 0)
        if scope != "settlements" and amount:
            entries.append(
                {
                    "date": item["expense_date"],
                    "amount": amount,
                    "category": item.get("category_id") or "uncategorized",
                    "kind": "shared",
                }
            )
    entries.extend(
        {
            "date": item["expense_date"],
            "amount": item["amount_paise"],
            "category": item.get("category_id") or "uncategorized",
            "kind": "personal",
        }
        for item in personal
    )
    tz = ZoneInfo(room["timezone"] if room else "Asia/Kolkata")
    settlements = []
    if room and scope != "personal":
        settlements = await store(request).db.settlements.find({"room_id": room["_id"]}).to_list(None)
    current_settlements = []
    for item in settlements:
        if scope in ("member", "all_my") and selected_id not in (item["from_user_id"], item["to_user_id"]):
            continue
        # A completed transfer belongs to its confirmation date, pending records to creation date.
        timestamp = (
            (item.get("completed_at") or item["created_at"])
            if item["status"] == "completed"
            else item["created_at"]
        )
        stamp = timestamp.replace(tzinfo=UTC) if timestamp.tzinfo is None else timestamp
        day = stamp.astimezone(tz).date()
        if start <= day <= end:
            current_settlements.append(item)
        if scope == "settlements" and previous_start <= day <= end and item["status"] == "completed":
            entries.append(
                {
                    "date": day.isoformat(),
                    "amount": item["amount_paise"],
                    "category": item["payment_method"],
                    "kind": "settlement",
                }
            )
    current = [e for e in entries if start.isoformat() <= e["date"] <= end.isoformat()]
    previous = [e for e in entries if previous_start.isoformat() <= e["date"] <= previous_end.isoformat()]
    categories, prior_categories = defaultdict(int), defaultdict(int)
    timeline = {}
    cursor = start
    group_monthly = (end - start).days > 100
    while cursor <= end:
        key = cursor.isoformat()[:7] if group_monthly else cursor.isoformat()
        timeline.setdefault(
            key, {"date": key, "amount_paise": 0, "shared_paise": 0, "personal_paise": 0, "settled_paise": 0}
        )
        cursor += timedelta(days=1)
    for entry in current:
        categories[entry["category"]] += entry["amount"]
        key = entry["date"][:7] if group_monthly else entry["date"]
        point = timeline[key]
        point["amount_paise"] += entry["amount"]
        point[
            {"shared": "shared_paise", "personal": "personal_paise", "settlement": "settled_paise"}[
                entry["kind"]
            ]
        ] += entry["amount"]
    for entry in previous:
        prior_categories[entry["category"]] += entry["amount"]
    member_totals = []
    if room and scope != "personal":
        period_expenses = [e for e in shared if start.isoformat() <= e["expense_date"] <= end.isoformat()]
        member_totals = balances(room["members"], period_expenses, current_settlements)
    all_time = []
    if room and scope != "personal":
        expenses = (
            await store(request).db.expenses.find({"room_id": room["_id"], "status": "posted"}).to_list(None)
        )
        all_time = balances(room["members"], expenses, settlements)
    return {
        "scope": scope,
        "period": period,
        "from": start.isoformat(),
        "to": end.isoformat(),
        "previous_from": previous_start.isoformat(),
        "previous_to": previous_end.isoformat(),
        "total_paise": sum(e["amount"] for e in current),
        "previous_total_paise": sum(e["amount"] for e in previous),
        "count": len(current),
        "currency": "INR",
        "shared_paise": sum(e["amount"] for e in current if e["kind"] == "shared"),
        "personal_paise": sum(e["amount"] for e in current if e["kind"] == "personal"),
        "by_category": [
            {
                "category_id": key,
                "name": category_names.get(key, "Uncategorized" if key == "uncategorized" else key.upper()),
                "amount_paise": categories[key],
                "previous_paise": prior_categories[key],
            }
            for key in sorted(set(categories) | set(prior_categories))
        ],
        "timeline": list(timeline.values()),
        "member_totals": member_totals,
        "settlements": {
            "completed_paise": sum(
                s["amount_paise"] for s in current_settlements if s["status"] == "completed"
            ),
            "pending_paise": sum(s["amount_paise"] for s in current_settlements if s["status"] == "pending"),
            "count": len(current_settlements),
        },
        "current_position": {
            "payable_paise": sum(
                -b["net_paise"] for b in all_time if b["user_id"] == owner_id and b["net_paise"] < 0
            ),
            "receivable_paise": sum(
                b["net_paise"] for b in all_time if b["user_id"] == owner_id and b["net_paise"] > 0
            ),
        },
        "position_basis": "all_time_unfiltered",
        "member_basis": "selected_period_activity",
    }
