import asyncio

from uuid import UUID

from fastapi import (
    APIRouter,
    Header,
    HTTPException,
    Query,
    WebSocket,
    WebSocketDisconnect,
    status,
)

from app import repositories
from app.auth import authenticate_websocket, get_user_from_authorization
from app.config import settings
from app.realtime import notification_connections
from app.schemas import (
    FcmTokenDeleteRequest,
    FcmTokenRequest,
    PushSubscriptionRequest,
)

router = APIRouter(prefix="/api/notifications", tags=["Notifications"])
websocket_router = APIRouter()
internal_router = APIRouter(prefix="/internal/v1", tags=["Internal"])


@internal_router.get("/analytics/alerts-snapshot")
def get_analytics_alerts_snapshot(
    limit: int = Query(100, ge=1, le=500),
    x_internal_service_key: str | None = Header(default=None, alias="X-Internal-Service-Key"),
):
    import hmac
    from app.database import get_connection

    expected = (settings.internal_service_token or "").strip()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Internal service token is not configured",
        )
    if not x_internal_service_key or not hmac.compare_digest(x_internal_service_key, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid X-Internal-Service-Key",
        )

    items = []
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT DISTINCT ON (event_id)
                    event_id,
                    category,
                    data,
                    created_at
                FROM notifications
                ORDER BY event_id, created_at DESC
                LIMIT %s;
                """,
                (limit,),
            )
            for event_id, category, data, created_at in cur.fetchall():
                payload = data if isinstance(data, dict) else {}
                farm_id = payload.get("farm_id") or payload.get("farmId")
                if not farm_id:
                    continue
                zone_id = payload.get("zone_id") or payload.get("zoneId") or "GLOBAL"
                sev = payload.get("severity")
                if not sev:
                    cat = str(category or "").lower()
                    sev = "CRITICAL" if cat == "danger" else ("MEDIUM" if cat == "warning" else "LOW")
                items.append(
                    {
                        "event_fingerprint": str(event_id),
                        "farm_id": str(farm_id),
                        "zone_id": str(zone_id),
                        "severity": str(sev).upper(),
                        "recorded_at": created_at.isoformat(),
                    }
                )
    return {"items": items}


@router.get("/push/vapid-public-key")
def get_vapid_public_key():
    if not settings.vapid_public_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Web push is not configured",
        )
    return {"public_key": settings.vapid_public_key}


@router.get("")
async def list_notifications_route(
    limit: int = Query(50, ge=1, le=100),
    unread_only: bool = False,
    authorization: str | None = Header(default=None),
):
    user = await get_user_from_authorization(authorization)
    return await asyncio.to_thread(
        repositories.list_notifications,
        user["id"],
        limit,
        unread_only,
    )


@router.post("/{notification_id}/read")
async def mark_read(
    notification_id: UUID,
    authorization: str | None = Header(default=None),
):
    user = await get_user_from_authorization(authorization)
    updated = await asyncio.to_thread(
        repositories.mark_notification_read,
        str(notification_id),
        user["id"],
    )
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notification not found",
        )
    return {"status": "read"}


@router.post("/read-all")
async def mark_all_read(
    authorization: str | None = Header(default=None),
):
    user = await get_user_from_authorization(authorization)
    count = await asyncio.to_thread(
        repositories.mark_all_notifications_read,
        user["id"],
    )
    return {"updated_count": count}


@router.post("/subscriptions", status_code=status.HTTP_204_NO_CONTENT)
async def save_subscription(
    subscription: PushSubscriptionRequest,
    authorization: str | None = Header(default=None),
):
    user = await get_user_from_authorization(authorization)
    await asyncio.to_thread(
        repositories.save_push_subscription,
        user["id"],
        str(subscription.endpoint),
        subscription.keys.p256dh,
        subscription.keys.auth,
    )


@router.post("/fcm-tokens", status_code=status.HTTP_204_NO_CONTENT)
async def register_fcm_token(
    token: FcmTokenRequest,
    authorization: str | None = Header(default=None),
):
    user = await get_user_from_authorization(authorization)
    await asyncio.to_thread(
        repositories.save_fcm_token,
        user["id"],
        token.token,
        token.platform,
    )


@router.delete("/fcm-tokens", status_code=status.HTTP_204_NO_CONTENT)
async def unregister_fcm_token(
    token: FcmTokenDeleteRequest,
    authorization: str | None = Header(default=None),
):
    user = await get_user_from_authorization(authorization)
    await asyncio.to_thread(
        repositories.delete_fcm_token,
        user["id"],
        token.token,
    )


@websocket_router.websocket("/ws/notifications")
async def notification_websocket(websocket: WebSocket):
    await websocket.accept()
    user = await authenticate_websocket(websocket)
    if user is None:
        return

    await notification_connections.register(websocket, user["id"])
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        await notification_connections.disconnect(websocket)
