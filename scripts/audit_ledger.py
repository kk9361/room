"""Read-only Atlas financial audit. Never prints credentials or personal purchase details."""

import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from app.core.config import Settings
from app.database.connection import client_for
from app.services.finance import balances, suggestions


async def main():
    settings = Settings()
    client = client_for(settings)
    try:
        await client.admin.command("ping")
        db = client[settings.mongodb_database]
        rooms = await db.rooms.find({}).to_list(None)
        report = {"database": settings.mongodb_database, "read_only": True, "rooms": []}
        for index, room in enumerate(rooms):
            expenses = await db.expenses.find({"room_id": room["_id"]}).to_list(None)
            settlements = await db.settlements.find({"room_id": room["_id"]}).to_list(
                None
            )
            totals = balances(room["members"], expenses, settlements)
            flows = suggestions(totals)
            report["rooms"].append(
                {
                    "room_number": index + 1,
                    "members": len(room["members"]),
                    "expenses": len(expenses),
                    "settlements": len(settlements),
                    "split_reconciliation": all(
                        sum(s["share_paise"] for s in e["splits"]) == e["total_paise"]
                        for e in expenses
                    ),
                    "integer_amounts": all(
                        type(e["total_paise"]) is int
                        and all(type(s["share_paise"]) is int for s in e["splits"])
                        for e in expenses
                    ),
                    "zero_sum": sum(b["net_paise"] for b in totals) == 0,
                    "payables_paise": sum(
                        -b["net_paise"] for b in totals if b["net_paise"] < 0
                    ),
                    "suggestions_paise": sum(f["amount_paise"] for f in flows),
                }
            )
        print(json.dumps(report, indent=2))
    except Exception as error:  # noqa: BLE001 - never print credentials from driver exceptions
        print(json.dumps({"read_only": True, "error_type": type(error).__name__}))
        return 1
    finally:
        await client.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
