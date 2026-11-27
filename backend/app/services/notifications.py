import asyncio
import json
from urllib.request import Request as HttpRequest, urlopen

from app.core.security import digest, now
from app.services.context import store


async def notify_user(request, user_id, room_id, event, resource_type, resource_id, message):
    # Retrying an event cannot create another popup or reset an already-read event.
    notification_id = digest(f"{event}:{resource_id}:{user_id}")[:24]
    result = await store(request).db.notifications.update_one(
        {"_id": notification_id},
        {
            "$setOnInsert": {
                "user_id": user_id,
                "room_id": room_id,
                "event": event,
                "resource_type": resource_type,
                "resource_id": resource_id,
                "message": message,
                "read": False,
                "created_at": now(),
                "updated_at": now(),
            }
        },
        upsert=True,
    )
    if result.upserted_id:
        tokens = await store(request).db.push_tokens.find(
            {"user_id": user_id, "active": True}, {"expo_push_token": 1}
        ).to_list(length=20)
        if tokens:
            data = {
                "tokens": [item["expo_push_token"] for item in tokens],
                "title": "RoomMate Ledger",
                "body": message[:180],
                "sound": "default",
                "channelId": "room-updates",
                "data": {"roomId": room_id, "resourceType": resource_type, "resourceId": resource_id},
            }
            try:
                await asyncio.to_thread(_send_expo_push, data)
            except Exception:
                # Persisted in-app activity remains available when the push provider is down.
                pass


def _send_expo_push(data):
    tokens = data.pop("tokens", [])
    for start in range(0, len(tokens), 100):
        body = [{**data, "to": token} for token in tokens[start : start + 100]]
        request = HttpRequest(
            "https://exp.host/--/api/v2/push/send",
            data=json.dumps(body).encode(),
            headers={"Content-Type": "application/json", "Accept": "application/json"},
            method="POST",
        )
        with urlopen(request, timeout=5):
            pass
