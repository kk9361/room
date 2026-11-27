import calendar
import re
from datetime import date

from fastapi import APIRouter, Depends, Request
from pymongo import ReturnDocument

from app.core.errors import require
from app.core.security import now, uid
from app.repositories.store import public
from app.schemas.requests import BudgetPlan, SavingsGoal
from app.services.auth import current_user
from app.services.context import audit, category_access, date_query, room_access, store

router = APIRouter(tags=["Budgets and savings"])


def month_dates(month):
    require(bool(re.fullmatch(r"20\d{2}-(0[1-9]|1[0-2])", month)), "Use YYYY-MM for budget month", 422)
    year, number = map(int, month.split("-"))
    return date(year, number, 1), date(year, number, calendar.monthrange(year, number)[1])


async def budget_view(request, scope, month):
    start, end = month_dates(month)
    private = scope.startswith("personal:")
    query = (
        {"owner_user_id": scope.split(":", 1)[1], "status": "active"}
        if private
        else {"room_id": scope, "status": "posted"}
    )
    expenses = (
        await store(request)
        .db["personal_expenses" if private else "expenses"]
        .find({**query, **date_query(start, end)})
        .to_list(None)
    )
    amount_key = "amount_paise" if private else "total_paise"
    budget = await store(request).db.budgets.find_one({"scope_key": scope, "month": month})
    result = public(budget) if budget else {"limit_paise": 0, "category_limits": [], "month": month}
    spent = sum(item[amount_key] for item in expenses)
    result.update(
        {
            "spent_paise": spent,
            "remaining_paise": result["limit_paise"] - spent,
            "over_budget": bool(result["limit_paise"] and spent > result["limit_paise"]),
        }
    )
    result["category_limits"] = [
        {
            **item,
            "spent_paise": sum(
                e[amount_key] for e in expenses if e.get("category_id") == item["category_id"]
            ),
        }
        for item in result["category_limits"]
    ]
    return result


async def save_budget(request, user, scope, month, body):
    month_dates(month)
    ids = [item.category_id for item in body.category_limits]
    require(len(ids) == len(set(ids)), "Choose each category once", 422)
    for category_id in ids:
        await category_access(request, category_id, scope)
    await store(request).db.budgets.update_one(
        {"scope_key": scope, "month": month},
        {
            "$set": {**body.model_dump(), "updated_at": now(), "updated_by": user["_id"]},
            "$setOnInsert": {"_id": uid(), "created_at": now()},
        },
        upsert=True,
    )
    await audit(
        request, user, "budget.update", "budget", month, None if scope.startswith("personal:") else scope
    )
    return await budget_view(request, scope, month)


@router.get("/personal/budgets/{month}")
async def personal_budget(month: str, request: Request, user=Depends(current_user)):
    return await budget_view(request, f"personal:{user['_id']}", month)


@router.put("/personal/budgets/{month}")
async def update_personal_budget(month: str, body: BudgetPlan, request: Request, user=Depends(current_user)):
    return await save_budget(request, user, f"personal:{user['_id']}", month, body)


@router.get("/rooms/{room_id}/budgets/{month}")
async def room_budget(room_id: str, month: str, request: Request, user=Depends(current_user)):
    await room_access(request, room_id, user)
    return await budget_view(request, room_id, month)


@router.put("/rooms/{room_id}/budgets/{month}")
async def update_room_budget(
    room_id: str, month: str, body: BudgetPlan, request: Request, user=Depends(current_user)
):
    await room_access(request, room_id, user, admin=True, write=True)
    return await save_budget(request, user, room_id, month, body)


@router.get("/personal/savings-goals")
async def goals(request: Request, user=Depends(current_user)):
    return await store(request).page(
        "savings_goals", {"owner_user_id": user["_id"], "status": "active"}, 1, 100
    )


@router.post("/personal/savings-goals", status_code=201)
async def create_goal(body: SavingsGoal, request: Request, user=Depends(current_user)):
    require(body.saved_paise <= body.target_paise, "Saved progress cannot exceed the target", 422)
    result = await store(request).insert(
        "savings_goals", {**body.model_dump(), "owner_user_id": user["_id"], "status": "active", "version": 0}
    )
    await audit(request, user, "savings_goal.create", "savings_goal", result["_id"])
    return public(result)


@router.put("/personal/savings-goals/{goal_id}/{version}")
async def update_goal(
    goal_id: str, version: int, body: SavingsGoal, request: Request, user=Depends(current_user)
):
    require(body.saved_paise <= body.target_paise, "Saved progress cannot exceed the target", 422)
    result = await store(request).db.savings_goals.find_one_and_update(
        {"_id": goal_id, "owner_user_id": user["_id"], "status": "active", "version": version},
        {"$set": {**body.model_dump(), "updated_at": now()}, "$inc": {"version": 1}},
        return_document=ReturnDocument.AFTER,
    )
    require(result, "Goal changed or unavailable. Refresh before updating.", 409)
    await audit(request, user, "savings_goal.update", "savings_goal", goal_id)
    return public(result)


@router.delete("/personal/savings-goals/{goal_id}")
async def archive_goal(goal_id: str, request: Request, user=Depends(current_user)):
    await store(request).update(
        "savings_goals", {"_id": goal_id, "owner_user_id": user["_id"]}, {"status": "archived"}
    )
    return {"message": "Savings goal archived"}
