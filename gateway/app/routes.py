"""Explicit route allowlist reverse proxy endpoints for SwiftletCare API Gateway (CP11.3 Phase B).

Enforces DEFAULT-DENY Architecture:
1. Public endpoints: GET /health and POST /api/auth/login ONLY.
2. Mandatory Bearer JWT validation & active account check for all protected endpoints.
3. Strict RBAC role enforcement (ADMIN, FARM_OWNER, TECHNICIAN).
4. Resource-level authorization:
   - Device scoping via Management GET /api/devices/{id}
   - Farm scoping via Management GET /api/farms/{id}
   - Cross-tenant device listing isolation (mandatory farm_id parameter)
   - FCM registration & notification userId identity verification (checks both userId & user_id)
   - Parameter ambiguity protection (rejects conflicting userId/user_id, farmId/farm_id with 400)
   - Fail-closed lock on unresolvable resources (alerts acknowledge/resolve, AI events, camera detail, notifications mark-as-read)
5. Explicit routes ONLY: All catch-all /{path:path} patterns are REMOVED. Any unlisted route or HTTP method fails closed with 404/405.
6. Admin exceptions apply strictly where allowed by contract; never bypass allowlist for unknown routes.
"""
from __future__ import annotations

import asyncio
import base64
import uuid
import hashlib
import logging
import os
import struct
import urllib.parse
from typing import Any, Dict, Optional
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect, status
from fastapi.responses import JSONResponse, StreamingResponse

from app.auth import (
    authenticate_raw_token,
    get_current_gateway_user,
    require_admin,
    require_any_authenticated,
    require_any_authenticated_header_or_query,
    require_roles,
    revoke_token,
)
from app.config import settings
from app.proxy import internal_service_headers_for, proxy_handler, validate_path_security
from app.resource_guard import (
    extract_param_safe,
    is_valid_uuid,
    resolve_alert_access,
    resolve_camera_access,
    resolve_device_access,
    resolve_farm_access,
    resolve_zone_code,
    verify_fcm_device_registration,
    verify_notification_user_query,
)

logger = logging.getLogger("gateway.routes")
router = APIRouter()


def _check_path_security(request: Request, path: str = "") -> None:
    """Security filter: Blocks dangerous encodings, ambiguous delimiters (%3f, %23),
    traversal sequences, and direct client access to /internal endpoints.
    """
    validate_path_security(request, path)


# =============================================================================
# 1. Management Service Routes
# =============================================================================

# --- A. Authentication Endpoints ---

@router.post(
    "/api/auth/login",
    tags=["Management - Auth (Public)"],
    summary="Public user authentication to acquire JWT token",
)
async def proxy_auth_login(request: Request) -> Response:
    """Public login route. No JWT required."""
    _check_path_security(request, "login")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path="/api/auth/login",
        timeout=settings.management_timeout_seconds,
    )


@router.get(
    "/api/auth/me",
    tags=["Management - Auth (Protected)"],
    summary="Get profile of currently authenticated user",
)
async def proxy_auth_me(
    request: Request,
    current_user: Dict[str, Any] = Depends(get_current_gateway_user),
) -> Response:
    """Introspection endpoint for authenticated user profile."""
    _check_path_security(request, "me")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path="/api/auth/me",
        timeout=settings.management_timeout_seconds,
    )


@router.post(
    "/api/auth/logout",
    tags=["Management - Auth (Protected)"],
    summary="Server-side logout and JWT token revocation (FR-UAM-02)",
)
async def proxy_auth_logout(
    request: Request,
    current_user: Dict[str, Any] = Depends(get_current_gateway_user),
) -> JSONResponse:
    """Revokes the current JWT bearer token in Redis and invalidates session."""
    auth_header = request.headers.get("authorization", "")
    token = auth_header.split(" ", 1)[1].strip() if " " in auth_header else auth_header.strip()
    if token:
        try:
            revoked = revoke_token(token)
        except Exception as exc:
            logger.error("Token revocation backend error during logout: %s", type(exc).__name__)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Service Unavailable: Token revocation backend unreachable",
            ) from exc
        if not revoked:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Service Unavailable: Token revocation backend unreachable",
            )
    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content={"status": "ok", "message": "Successfully logged out"},
    )


# --- Users Management Endpoints (Strict Admin RBAC - FR-UAM-05) ---

@router.get(
    "/api/users",
    tags=["Management - Users (Admin Only)"],
    summary="List all users (Admin only)",
)
async def proxy_list_users(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Response:
    _check_path_security(request, "users")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path="/api/users",
        timeout=settings.management_timeout_seconds,
    )


@router.post(
    "/api/users",
    tags=["Management - Users (Admin Only)"],
    summary="Create a new user (Admin only)",
)
async def proxy_create_user(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Response:
    _check_path_security(request, "users")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path="/api/users",
        timeout=settings.management_timeout_seconds,
    )


@router.get(
    "/api/users/{user_id}",
    tags=["Management - Users (Admin Only)"],
    summary="Get user detail (Admin only)",
)
async def proxy_get_user(
    request: Request,
    user_id: str,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Response:
    _check_path_security(request, f"users/{user_id}")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/users/{user_id}",
        timeout=settings.management_timeout_seconds,
    )


@router.put(
    "/api/users/{user_id}",
    tags=["Management - Users (Admin Only)"],
    summary="Update user details (Admin only)",
)
async def proxy_update_user(
    request: Request,
    user_id: str,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Response:
    _check_path_security(request, f"users/{user_id}")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/users/{user_id}",
        timeout=settings.management_timeout_seconds,
    )


@router.patch(
    "/api/users/{user_id}/status",
    tags=["Management - Users (Admin Only)"],
    summary="Update user status (Admin only)",
)
async def proxy_update_user_status(
    request: Request,
    user_id: str,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Response:
    _check_path_security(request, f"users/{user_id}/status")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/users/{user_id}/status",
        timeout=settings.management_timeout_seconds,
    )


@router.delete(
    "/api/users/{user_id}",
    tags=["Management - Users (Admin Only)"],
    summary="Delete user (Admin only)",
)
async def proxy_delete_user(
    request: Request,
    user_id: str,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Response:
    _check_path_security(request, f"users/{user_id}")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/users/{user_id}",
        timeout=settings.management_timeout_seconds,
    )


# --- B. Technician Endpoints (Strict RBAC) ---

@router.post(
    "/api/technicians/{technician_id}/farms/{farm_id}/assign",
    tags=["Management - Technicians (Admin Only)"],
    summary="Assign a farm to a technician (Admin only)",
)
async def proxy_technician_assign(
    request: Request,
    technician_id: str,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Response:
    """Assign farm to technician. Strictly requires ADMIN role."""
    path = f"{technician_id}/farms/{farm_id}/assign"
    _check_path_security(request, path)
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/technicians/{path}",
        timeout=settings.management_timeout_seconds,
    )


@router.delete(
    "/api/technicians/{technician_id}/farms/{farm_id}/assign",
    tags=["Management - Technicians (Admin Only)"],
    summary="Unassign a farm from a technician (Admin only)",
)
async def proxy_technician_unassign(
    request: Request,
    technician_id: str,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Response:
    """Unassign farm from technician. Strictly requires ADMIN role."""
    path = f"{technician_id}/farms/{farm_id}/assign"
    _check_path_security(request, path)
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/technicians/{path}",
        timeout=settings.management_timeout_seconds,
    )


@router.get(
    "/api/technicians",
    tags=["Management - Technicians"],
    summary="List all technicians (Admin or Technician only)",
)
async def proxy_technicians_list(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "TECHNICIAN")),
) -> Response:
    """Lists technicians. Forbidden for FARM_OWNER."""
    _check_path_security(request, "")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path="/api/technicians",
        timeout=settings.management_timeout_seconds,
    )


@router.get(
    "/api/technicians/{technician_id}",
    tags=["Management - Technicians"],
    summary="Get technician profile",
)
async def proxy_technician_profile(
    request: Request,
    technician_id: str,
    current_user: Dict[str, Any] = Depends(get_current_gateway_user),
) -> Response:
    """Access technician profile. Requires ADMIN or technician self."""
    _check_path_security(request, technician_id)

    roles = current_user.get("roles") or []
    caller_id = str(current_user.get("id") or current_user.get("sub", ""))
    if "ADMIN" not in roles and caller_id != technician_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot access another technician's profile",
        )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/technicians/{technician_id}",
        timeout=settings.management_timeout_seconds,
    )


@router.get(
    "/api/technicians/{technician_id}/dashboard",
    tags=["Management - Technicians"],
    summary="Get technician dashboard",
)
async def proxy_technician_dashboard(
    request: Request,
    technician_id: str,
    current_user: Dict[str, Any] = Depends(get_current_gateway_user),
) -> Response:
    """Access technician dashboard. Requires ADMIN or technician self."""
    _check_path_security(request, f"{technician_id}/dashboard")

    roles = current_user.get("roles") or []
    caller_id = str(current_user.get("id") or current_user.get("sub", ""))
    if "ADMIN" not in roles and caller_id != technician_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot access another technician's dashboard",
        )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/technicians/{technician_id}/dashboard",
        timeout=settings.management_timeout_seconds,
    )


@router.get(
    "/api/technicians/{technician_id}/farms/{farm_id}",
    tags=["Management - Technicians"],
    summary="Get technician assignment for farm",
)
async def proxy_technician_farm_assignment(
    request: Request,
    technician_id: str,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(get_current_gateway_user),
) -> Response:
    """Access technician farm assignment. Requires ADMIN or technician self."""
    subpath = f"{technician_id}/farms/{farm_id}"
    _check_path_security(request, subpath)

    roles = current_user.get("roles") or []
    caller_id = str(current_user.get("id") or current_user.get("sub", ""))
    if "ADMIN" not in roles and caller_id != technician_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot access another technician's assignment",
        )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/technicians/{subpath}",
        timeout=settings.management_timeout_seconds,
    )


@router.get(
    "/api/technicians/{technician_id}/farms",
    tags=["Management - Technicians"],
    summary="Get farms assigned to technician",
)
async def proxy_technician_farms(
    request: Request,
    technician_id: str,
    current_user: Dict[str, Any] = Depends(get_current_gateway_user),
) -> Response:
    """Access technician assigned farms. Requires ADMIN or technician self."""
    subpath = f"{technician_id}/farms"
    _check_path_security(request, subpath)

    roles = current_user.get("roles") or []
    caller_id = str(current_user.get("id") or current_user.get("sub", ""))
    if "ADMIN" not in roles and caller_id != technician_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot access another technician's farms",
        )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/technicians/{subpath}",
        timeout=settings.management_timeout_seconds,
    )


@router.get(
    "/api/technicians/{technician_id}/farms/{farm_id}/devices",
    tags=["Management - Technicians"],
    summary="Get devices in an assigned farm for technician",
)
async def proxy_technician_farm_devices(
    request: Request,
    technician_id: str,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(get_current_gateway_user),
) -> Response:
    """Access devices in an assigned farm. Requires ADMIN or technician self."""
    subpath = f"{technician_id}/farms/{farm_id}/devices"
    _check_path_security(request, subpath)

    roles = current_user.get("roles") or []
    caller_id = str(current_user.get("id") or current_user.get("sub", ""))
    if "ADMIN" not in roles and caller_id != technician_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot access another technician's farm devices",
        )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/technicians/{subpath}",
        timeout=settings.management_timeout_seconds,
    )


@router.get(
    "/api/technicians/{technician_id}/farms/{farm_id}/devices/{device_id}",
    tags=["Management - Technicians"],
    summary="Get device detail in an assigned farm for technician",
)
async def proxy_technician_farm_device_detail(
    request: Request,
    technician_id: str,
    farm_id: str,
    device_id: str,
    current_user: Dict[str, Any] = Depends(get_current_gateway_user),
) -> Response:
    """Access device detail in an assigned farm. Requires ADMIN or technician self."""
    subpath = f"{technician_id}/farms/{farm_id}/devices/{device_id}"
    _check_path_security(request, subpath)

    roles = current_user.get("roles") or []
    caller_id = str(current_user.get("id") or current_user.get("sub", ""))
    if "ADMIN" not in roles and caller_id != technician_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot access another technician's device detail",
        )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/technicians/{subpath}",
        timeout=settings.management_timeout_seconds,
    )


@router.api_route(
    "/api/technicians/me/installations",
    methods=["GET", "POST"],
    tags=["Management - Technicians"],
    summary="List or create technician device installation workflows (PR #36 / INT05)",
)
@router.api_route(
    "/api/technicians/me/installations/{subpath:path}",
    methods=["GET", "POST", "PUT", "PATCH"],
    tags=["Management - Technicians"],
    summary="Manage technician device installation workflow steps (PR #36 / INT05)",
)
async def proxy_technician_installations(
    request: Request,
    subpath: str = "",
    current_user: Dict[str, Any] = Depends(require_roles("TECHNICIAN")),
) -> Response:
    """Proxy Technician Installation workflow endpoints to Management Service (TECHNICIAN role only)."""
    clean_sub = subpath.strip("/")
    check_path = f"me/installations/{clean_sub}" if clean_sub else "me/installations"
    _check_path_security(request, check_path)
    upstream = f"/api/technicians/me/installations/{clean_sub}" if clean_sub else "/api/technicians/me/installations"
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=upstream,
        timeout=settings.management_timeout_seconds,
    )


# --- C. Farm & Device Endpoints (Management Service) ---

@router.get(
    "/api/farms",
    tags=["Management - Farms"],
    summary="List accessible farms (scoped by management_db tenancy filter)",
)
async def proxy_farms_list(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "TECHNICIAN", "FARM_OWNER")),
) -> Response:
    """List farms accessible to current user."""
    _check_path_security(request, "")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path="/api/farms",
        timeout=settings.management_timeout_seconds,
    )


@router.get(
    "/api/farms/{farm_id}",
    tags=["Management - Farms"],
    summary="Get farm details with resource authorization",
)
async def proxy_farm_detail(
    request: Request,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "TECHNICIAN", "FARM_OWNER")),
) -> Response:
    """Get single farm details. Supports canonical UUID or authorized farm_code."""
    _check_path_security(request, farm_id)
    canonical_farm_id = await resolve_farm_access(farm_id, request)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/farms/{canonical_farm_id}",
        timeout=settings.management_timeout_seconds,
    )


@router.get(
    "/api/farms/{farm_id}/zones",
    tags=["Management - Farms"],
    summary="List zones of a farm",
)
async def proxy_farm_zones(
    request: Request,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "TECHNICIAN", "FARM_OWNER")),
) -> Response:
    """List zones of farm. Supports canonical UUID or authorized farm_code."""
    _check_path_security(request, f"{farm_id}/zones")
    canonical_farm_id = await resolve_farm_access(farm_id, request)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/farms/{canonical_farm_id}/zones",
        timeout=settings.management_timeout_seconds,
    )


@router.get(
    "/api/devices",
    tags=["Management - Devices"],
    summary="List devices with mandatory farm isolation for non-admins",
)
async def proxy_devices_list(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "TECHNICIAN", "FARM_OWNER")),
) -> Response:
    """List devices. Non-admins must provide farm_id / farmId. Normalizes farm and zone identifiers."""
    _check_path_security(request, "")
    roles = current_user.get("roles") or []
    farm_id = extract_param_safe(request, ["farm_id", "farmId"])

    canonical_farm_id = None
    if farm_id:
        canonical_farm_id = await resolve_farm_access(farm_id, request)
    elif "ADMIN" not in roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: 'farm_id' parameter required for non-admin users to prevent cross-tenant exposure",
        )

    # Validate / resolve zone_id if present
    zone_id = request.query_params.get("zone_id")
    canonical_zone_id = None
    if zone_id:
        if is_valid_uuid(zone_id):
            canonical_zone_id = zone_id.strip()
        else:
            # If not a UUID, it must be resolved via parent farm
            if canonical_farm_id:
                canonical_zone_id = await resolve_zone_code(canonical_farm_id, zone_id, request)
                if not canonical_zone_id:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Bad Request: Zone identifier '{zone_id}' not found in farm",
                    )
            else:
                # Rule 4: Never resolve a zone code globally when it is only unique within a farm!
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Bad Request: zone_id must be a valid UUID. Zone codes cannot be resolved globally without parent farm context.",
                )

    # Canonicalize query: ensure upstream Management receives canonical farm_id and zone_id
    query_dict = dict(request.query_params)
    query_dict.pop("farmId", None)
    if canonical_farm_id:
        query_dict["farm_id"] = canonical_farm_id
    if canonical_zone_id:
        query_dict["zone_id"] = canonical_zone_id
    canonical_qs = urllib.parse.urlencode(query_dict)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path="/api/devices",
        timeout=settings.management_timeout_seconds,
        canonical_query=canonical_qs,
    )


@router.get(
    "/api/devices/{device_id}",
    tags=["Management - Devices"],
    summary="Get device details with authorization",
)
async def proxy_device_detail(
    request: Request,
    device_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "TECHNICIAN", "FARM_OWNER")),
) -> Response:
    """Get device details."""
    _check_path_security(request, device_id)
    await resolve_device_access(device_id, request)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/devices/{device_id}",
        timeout=settings.management_timeout_seconds,
    )


@router.get(
    "/api/zones/{zone_id}",
    tags=["Management - Zones"],
    summary="Get zone details (UUID only)",
)
async def proxy_zone_detail(
    request: Request,
    zone_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "TECHNICIAN", "FARM_OWNER")),
) -> Response:
    """Get zone details. Requires valid UUID; bare zone codes cannot be resolved globally without parent farm context."""
    _check_path_security(request, zone_id)
    if not is_valid_uuid(zone_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bad Request: zone_id must be a valid UUID. Zone codes cannot be resolved globally without parent farm context.",
        )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/zones/{zone_id}",
        timeout=settings.management_timeout_seconds,
    )


@router.post(
    "/api/farms",
    tags=["Management - Farms"],
    summary="Create a new farm (Admin or Farm Owner)",
)
async def proxy_farm_create(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER")),
) -> Response:
    _check_path_security(request, "")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path="/api/farms",
        timeout=settings.management_timeout_seconds,
    )


@router.put(
    "/api/farms/{farm_id}",
    tags=["Management - Farms"],
    summary="Update farm metadata (Admin or owning Farm Owner)",
)
async def proxy_farm_update(
    request: Request,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER")),
) -> Response:
    _check_path_security(request, farm_id)
    canonical_farm_id = await resolve_farm_access(farm_id, request)
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/farms/{canonical_farm_id}",
        timeout=settings.management_timeout_seconds,
    )


@router.delete(
    "/api/farms/{farm_id}",
    tags=["Management - Farms"],
    summary="Delete a farm (Admin only)",
)
async def proxy_farm_delete(
    request: Request,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Response:
    _check_path_security(request, farm_id)
    canonical_farm_id = await resolve_farm_access(farm_id, request)
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/farms/{canonical_farm_id}",
        timeout=settings.management_timeout_seconds,
    )


@router.post(
    "/api/farms/{farm_id}/approve",
    tags=["Management - Farms"],
    summary="Approve a pending or rejected farm (Admin only)",
)
async def proxy_farm_approve(
    request: Request,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Response:
    _check_path_security(request, farm_id)
    canonical_farm_id = await resolve_farm_access(farm_id, request)
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/farms/{canonical_farm_id}/approve",
        timeout=settings.management_timeout_seconds,
    )


@router.post(
    "/api/farms/{farm_id}/reject",
    tags=["Management - Farms"],
    summary="Reject a pending farm (Admin only)",
)
async def proxy_farm_reject(
    request: Request,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Response:
    _check_path_security(request, farm_id)
    canonical_farm_id = await resolve_farm_access(farm_id, request)
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/farms/{canonical_farm_id}/reject",
        timeout=settings.management_timeout_seconds,
    )


@router.post(
    "/api/farms/{farm_id}/zones",
    tags=["Management - Zones"],
    summary="Create a zone inside an authorized farm (Admin or owning Farm Owner)",
)
async def proxy_zone_create(
    request: Request,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER")),
) -> Response:
    _check_path_security(request, f"{farm_id}/zones")
    canonical_farm_id = await resolve_farm_access(farm_id, request)
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/farms/{canonical_farm_id}/zones",
        timeout=settings.management_timeout_seconds,
    )


@router.put(
    "/api/zones/{zone_id}",
    tags=["Management - Zones"],
    summary="Update a zone (Admin or owning Farm Owner)",
)
async def proxy_zone_update(
    request: Request,
    zone_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER")),
) -> Response:
    _check_path_security(request, zone_id)
    if not is_valid_uuid(zone_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bad Request: zone_id must be a valid UUID.",
        )
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/zones/{zone_id}",
        timeout=settings.management_timeout_seconds,
    )


@router.delete(
    "/api/zones/{zone_id}",
    tags=["Management - Zones"],
    summary="Delete a zone (Admin or owning Farm Owner)",
)
async def proxy_zone_delete(
    request: Request,
    zone_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER")),
) -> Response:
    _check_path_security(request, zone_id)
    if not is_valid_uuid(zone_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bad Request: zone_id must be a valid UUID.",
        )
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/zones/{zone_id}",
        timeout=settings.management_timeout_seconds,
    )


@router.post(
    "/api/devices",
    tags=["Management - Devices"],
    summary="Register a new device in an approved farm (Admin, owning Farm Owner, or assigned Technician)",
)
async def proxy_device_create(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER", "TECHNICIAN")),
) -> Response:
    _check_path_security(request, "")
    try:
        body_json = await request.json()
    except Exception:
        body_json = None
    if isinstance(body_json, dict) and body_json.get("farm_id"):
        await resolve_farm_access(str(body_json["farm_id"]), request)
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path="/api/devices",
        timeout=settings.management_timeout_seconds,
    )


@router.put(
    "/api/devices/{device_id}",
    tags=["Management - Devices"],
    summary="Update device metadata (Admin or owning Farm Owner)",
)
async def proxy_device_update(
    request: Request,
    device_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER")),
) -> Response:
    _check_path_security(request, device_id)
    await resolve_device_access(device_id, request)
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/devices/{device_id}",
        timeout=settings.management_timeout_seconds,
    )


@router.patch(
    "/api/devices/{device_id}/zone",
    tags=["Management - Devices"],
    summary="Update device zone assignment (Admin, owning Farm Owner, or assigned Technician)",
)
async def proxy_device_zone_update(
    request: Request,
    device_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER", "TECHNICIAN")),
) -> Response:
    _check_path_security(request, device_id)
    await resolve_device_access(device_id, request)
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/devices/{device_id}/zone",
        timeout=settings.management_timeout_seconds,
    )


@router.delete(
    "/api/devices/{device_id}",
    tags=["Management - Devices"],
    summary="Delete a device from registry (Admin or owning Farm Owner)",
)
async def proxy_device_delete(
    request: Request,
    device_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER")),
) -> Response:
    _check_path_security(request, device_id)
    await resolve_device_access(device_id, request)
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/devices/{device_id}",
        timeout=settings.management_timeout_seconds,
    )


# =============================================================================
# 2. IoT Service Routes (/api/iot/*)
# =============================================================================

@router.post(
    "/api/iot/devices/{device_id}/commands/relay",
    tags=["IoT - Commands"],
    summary="Send relay actuator command",
)
async def proxy_iot_relay_post(
    request: Request,
    device_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "TECHNICIAN", "FARM_OWNER")),
) -> Response:
    """Relay commands strictly require device ownership/assignment."""
    path = f"devices/{device_id}/commands/relay"
    _check_path_security(request, path)
    await resolve_device_access(device_id, request)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.iot_service_url,
        upstream_path=f"/api/iot/{path}",
        timeout=settings.iot_timeout_seconds,
    )


@router.post(
    "/api/iot/devices/{device_id}/commands/config",
    tags=["IoT - Commands"],
    summary="Send device config command",
)
async def proxy_iot_config_post(
    request: Request,
    device_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "TECHNICIAN", "FARM_OWNER")),
) -> Response:
    """Configuration command requires device authorization."""
    path = f"devices/{device_id}/commands/config"
    _check_path_security(request, path)
    await resolve_device_access(device_id, request)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.iot_service_url,
        upstream_path=f"/api/iot/{path}",
        timeout=settings.iot_timeout_seconds,
    )


@router.put(
    "/api/iot/devices/{device_id}/config",
    tags=["IoT - Configuration"],
    summary="Configure IoT device parameters (Blocked: Upstream IoT service uses POST /commands/config)",
)
async def proxy_iot_config_put(
    request: Request,
    device_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "TECHNICIAN", "FARM_OWNER")),
) -> Response:
    """Device configuration update requires device authorization.

    BLOCKED / NOT IMPLEMENTED UPSTREAM:
    Upstream IoT Service implements asynchronous command dispatch via POST /api/iot/devices/{device_id}/commands/config
    and does NOT expose a synchronous PUT /config endpoint.
    """
    path = f"devices/{device_id}/config"
    _check_path_security(request, path)
    await resolve_device_access(device_id, request)

    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="NOT_IMPLEMENTED: Upstream IoT Service does not support synchronous PUT /config. Use POST /api/iot/devices/{device_id}/commands/config for environmental configuration.",
    )


@router.get(
    "/api/iot/devices/{device_id}/commands",
    tags=["IoT - Commands"],
    summary="List command history for a specific device",
)
async def proxy_iot_device_commands(
    request: Request,
    device_id: str,
    limit: Optional[int] = Query(None, ge=1, le=500),
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "TECHNICIAN", "FARM_OWNER")),
) -> Response:
    """Command history strictly requires device ownership/assignment."""
    path = f"devices/{device_id}/commands"
    _check_path_security(request, path)
    await resolve_device_access(device_id, request)

    canonical_qs = f"limit={limit}" if limit is not None else ""
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.iot_service_url,
        upstream_path=f"/api/iot/{path}",
        timeout=settings.iot_timeout_seconds,
        canonical_query=canonical_qs,
    )


@router.get(
    "/api/iot/commands/{command_id}",
    tags=["IoT - Commands"],
    summary="Query command lifecycle status (non-admins: authorized via the command's device)",
)
async def proxy_iot_command_status(
    request: Request,
    command_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Command lifecycle state (INT05-R3 command-to-device resolver).

    Non-admins: the command is looked up with the trusted service credential, then access to its
    deviceId is verified via Management (owner / assigned technician). Unknown and other-tenant
    commands both return the same 403 so a guessed command id reveals nothing.
    """
    path = f"commands/{command_id}"
    _check_path_security(request, path)
    roles = current_user.get("roles") or []
    if "ADMIN" not in roles:
        denied = HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: command not accessible")
        client = getattr(request.app.state, "http_client", None) or httpx.AsyncClient()
        try:
            lookup = await client.get(
                f"{settings.iot_service_url.rstrip('/')}/api/iot/{path}",
                headers={
                    **internal_service_headers_for(settings.iot_service_url),
                    "X-Correlation-ID": getattr(request.state, "correlation_id", "unknown-cid"),
                },
                timeout=settings.iot_timeout_seconds,
            )
        except (httpx.ConnectError, httpx.TimeoutException, httpx.NetworkError) as exc:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                                detail="Service Unavailable: command resolver unreachable") from exc
        if lookup.status_code >= 500:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                                detail=f"Service Unavailable: IoT Service error ({lookup.status_code})")
        if lookup.status_code != status.HTTP_200_OK:
            raise denied
        try:
            device_id = str(lookup.json().get("deviceId") or "")
        except ValueError:
            device_id = ""
        if not device_id:
            raise denied
        try:
            await resolve_device_access(device_id, request)
        except HTTPException as exc:
            if exc.status_code in (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND):
                raise denied from exc
            raise

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.iot_service_url,
        upstream_path=f"/api/iot/{path}",
        timeout=settings.iot_timeout_seconds,
    )


@router.get(
    "/api/iot/devices/{device_id}/telemetry",
    tags=["IoT - Telemetry"],
    summary="Get device telemetry",
)
async def proxy_iot_device_telemetry(
    request: Request,
    device_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Get device telemetry requires device authorization."""
    path = f"devices/{device_id}/telemetry"
    _check_path_security(request, path)
    await resolve_device_access(device_id, request)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.iot_service_url,
        upstream_path=f"/api/iot/{path}",
        timeout=settings.iot_timeout_seconds,
    )


@router.get(
    "/api/iot/devices/{device_id}/telemetry/latest",
    tags=["IoT - Telemetry"],
    summary="Get latest device telemetry",
)
async def proxy_iot_device_telemetry_latest(
    request: Request,
    device_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Get latest device telemetry requires device authorization."""
    path = f"devices/{device_id}/telemetry/latest"
    _check_path_security(request, path)
    await resolve_device_access(device_id, request)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.iot_service_url,
        upstream_path=f"/api/iot/{path}",
        timeout=settings.iot_timeout_seconds,
    )


@router.get(
    "/api/iot/devices/{device_id}/presence",
    tags=["IoT - Presence"],
    summary="Get single device presence",
)
async def proxy_iot_device_presence(
    request: Request,
    device_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Get single device presence status requires device authorization."""
    path = f"devices/{device_id}/presence"
    _check_path_security(request, path)
    await resolve_device_access(device_id, request)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.iot_service_url,
        upstream_path=f"/api/iot/{path}",
        timeout=settings.iot_timeout_seconds,
    )


@router.get(
    "/api/iot/devices/{device_id}/presence/history",
    tags=["IoT - Presence"],
    summary="Get device presence transition history",
)
async def proxy_iot_device_presence_history(
    request: Request,
    device_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Get durable device presence transition history. Requires device authorization."""
    path = f"devices/{device_id}/presence/history"
    _check_path_security(request, path)
    await resolve_device_access(device_id, request)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.iot_service_url,
        upstream_path=f"/api/iot/{path}",
        timeout=settings.iot_timeout_seconds,
    )


@router.get(
    "/api/iot/devices/{device_id}/history",
    tags=["IoT - History (Legacy Alias)"],
    summary="Get device history (Legacy alias mapped to /presence/history)",
)
async def proxy_iot_device_history(
    request: Request,
    device_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Get device history. Upstream contract maps to /presence/history (telemetry history is at /telemetry)."""
    _check_path_security(request, f"devices/{device_id}/history")
    await resolve_device_access(device_id, request)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.iot_service_url,
        upstream_path=f"/api/iot/devices/{device_id}/presence/history",
        timeout=settings.iot_timeout_seconds,
    )


@router.get(
    "/api/iot/farms/{farm_id}/telemetry",
    tags=["IoT - Farm Telemetry"],
    summary="Get farm telemetry",
)
async def proxy_iot_farm_telemetry(
    request: Request,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Get farm telemetry requires farm authorization."""
    _check_path_security(request, f"farms/{farm_id}/telemetry")
    canonical_farm_id = await resolve_farm_access(farm_id, request)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.iot_service_url,
        upstream_path=f"/api/iot/farms/{canonical_farm_id}/telemetry",
        timeout=settings.iot_timeout_seconds,
    )


@router.get(
    "/api/iot/farms/{farm_id}/telemetry/latest",
    tags=["IoT - Farm Telemetry"],
    summary="Get latest farm telemetry",
)
async def proxy_iot_farm_telemetry_latest(
    request: Request,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Get latest farm telemetry requires farm authorization."""
    _check_path_security(request, f"farms/{farm_id}/telemetry/latest")
    canonical_farm_id = await resolve_farm_access(farm_id, request)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.iot_service_url,
        upstream_path=f"/api/iot/farms/{canonical_farm_id}/telemetry/latest",
        timeout=settings.iot_timeout_seconds,
    )


@router.get(
    "/api/iot/devices/presence",
    tags=["IoT - Global Presence"],
    summary="Get global device presence list (Admin only)",
)
async def proxy_iot_devices_presence_global(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Response:
    """Unscoped device presence listing is restricted to ADMIN."""
    _check_path_security(request, "devices/presence")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.iot_service_url,
        upstream_path="/api/iot/devices/presence",
        timeout=settings.iot_timeout_seconds,
    )


# =============================================================================
# 3. AI Service Routes (/api/v1/ai/*)
# =============================================================================

@router.get(
    "/api/v1/ai/cameras",
    tags=["AI Service - Cameras"],
    summary="List AI cameras (non-admins: mandatory farmId, verified farm access)",
)
async def proxy_ai_cameras(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """List AI cameras. Non-admins must pass a farmId they own or are assigned to (INT05-R3);
    AI Service then filters by camera metadata farmId and drops cameras whose farm is unresolved."""
    _check_path_security(request, "cameras")
    farm_id = extract_param_safe(request, ["farm_id", "farmId"])

    roles = current_user.get("roles") or []
    if "ADMIN" not in roles:
        if not farm_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: 'farmId' parameter required for non-admin camera listing",
            )
        farm_id = await resolve_farm_access(farm_id, request)
        if not farm_id:  # never forward an unfiltered list for a non-admin
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: farm not resolvable")

    canonical_qs = urllib.parse.urlencode({"farm_id": farm_id}) if farm_id else ""

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path="/api/v1/ai/cameras",
        timeout=settings.ai_timeout_seconds,
        canonical_query=canonical_qs,
    )


@router.get(
    "/api/v1/ai/cameras/{camera_id}",
    tags=["AI Service - Camera Detail"],
    summary="Get single AI camera details with authorization",
)
async def proxy_ai_camera_detail(
    request: Request,
    camera_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Camera detail endpoint with authoritative camera ownership resolution.
    Upstream contract exposes technical status at /api/v1/ai/cameras/{cameraId}/status.
    """
    _check_path_security(request, f"cameras/{camera_id}")
    canonical_camera_id = await resolve_camera_access(
        camera_id,
        request,
        locked_detail="Forbidden: AI camera detail is locked pending camera-to-farm resolver",
    )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path=f"/api/v1/ai/cameras/{canonical_camera_id}/status",
        timeout=settings.ai_timeout_seconds,
    )


@router.get(
    "/api/v1/ai/cameras/{camera_id}/status",
    tags=["AI Service - Camera Detail"],
    summary="Get single AI camera status with authorization",
)
async def proxy_ai_camera_status(
    request: Request,
    camera_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Direct status endpoint for AI camera with authoritative camera ownership resolution."""
    _check_path_security(request, f"cameras/{camera_id}/status")
    canonical_camera_id = await resolve_camera_access(
        camera_id,
        request,
        locked_detail="Forbidden: AI camera detail is locked pending camera-to-farm resolver",
    )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path=f"/api/v1/ai/cameras/{canonical_camera_id}/status",
        timeout=settings.ai_timeout_seconds,
    )


@router.get(
    "/api/v1/ai/cameras/{camera_id}/counts/latest",
    tags=["AI Service - Cameras"],
    summary="Get latest canonical bird count for camera with authorization",
)
async def proxy_ai_camera_count_latest(
    request: Request,
    camera_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Latest bird count for camera with authoritative camera ownership resolution."""
    _check_path_security(request, f"cameras/{camera_id}/counts/latest")
    canonical_camera_id = await resolve_camera_access(
        camera_id,
        request,
        locked_detail="Forbidden: AI camera counts are restricted to ADMIN pending camera-to-farm resolver",
    )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path=f"/api/v1/ai/cameras/{canonical_camera_id}/counts/latest",
        timeout=settings.ai_timeout_seconds,
    )


@router.get(
    "/api/v1/ai/cameras/{camera_id}/counts",
    tags=["AI Service - Cameras"],
    summary="List historical bird count updates for camera with authorization",
)
async def proxy_ai_camera_counts(
    request: Request,
    camera_id: str,
    limit: Optional[int] = Query(None, ge=1, le=500),
    startTime: Optional[str] = Query(None),
    endTime: Optional[str] = Query(None),
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Historical count updates for camera with authoritative camera ownership resolution."""
    _check_path_security(request, f"cameras/{camera_id}/counts")
    canonical_camera_id = await resolve_camera_access(
        camera_id,
        request,
        locked_detail="Forbidden: AI camera counts are restricted to ADMIN pending camera-to-farm resolver",
    )

    # Strictly allowlist parameters and apply standard URL encoding to prevent parameter injection / malformed timestamps
    query_dict: dict[str, str] = {}
    if limit is not None:
        query_dict["limit"] = str(limit)
    if startTime:
        query_dict["startTime"] = startTime
    if endTime:
        query_dict["endTime"] = endTime
    canonical_qs = urllib.parse.urlencode(query_dict)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path=f"/api/v1/ai/cameras/{canonical_camera_id}/counts",
        timeout=settings.ai_timeout_seconds,
        canonical_query=canonical_qs,
    )


@router.get(
    "/api/v1/ai/cameras/{camera_id}/detections/latest",
    tags=["AI Service - Cameras"],
    summary="Get latest canonical detection result for camera with authorization",
)
async def proxy_ai_camera_detection_latest(
    request: Request,
    camera_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Latest detection result for camera with authoritative camera ownership resolution."""
    _check_path_security(request, f"cameras/{camera_id}/detections/latest")
    canonical_camera_id = await resolve_camera_access(
        camera_id,
        request,
        locked_detail="Forbidden: AI camera detections are restricted to ADMIN pending camera-to-farm resolver",
    )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path=f"/api/v1/ai/cameras/{canonical_camera_id}/detections/latest",
        timeout=settings.ai_timeout_seconds,
    )


@router.get(
    "/api/v1/ai/cameras/{camera_id}/stream",
    tags=["AI Service - Cameras"],
    summary="Proxy live MJPEG video stream for an authorized AI camera",
)
async def proxy_ai_camera_stream(
    request: Request,
    camera_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated_header_or_query),
) -> Response:
    """Stream MJPEG frames from AI Service with header-or-query JWT and camera access check."""
    _check_path_security(request, f"cameras/{camera_id}/stream")
    canonical_camera_id = await resolve_camera_access(
        camera_id,
        request,
        locked_detail="Forbidden: AI camera stream is restricted pending camera-to-farm resolver",
    )

    upstream_url = f"{settings.ai_service_url.rstrip('/')}/api/v1/ai/cameras/{canonical_camera_id}/stream"
    correlation_id = getattr(request.state, "correlation_id", "stream-cid")
    client = getattr(request.app.state, "http_client", None)
    owns_client = False
    if client is None:
        client = httpx.AsyncClient()
        owns_client = True

    upstream_req = client.build_request(
        "GET",
        upstream_url,
        headers={"X-Correlation-ID": correlation_id},
        timeout=httpx.Timeout(connect=10.0, read=None, write=10.0, pool=10.0),
    )
    try:
        upstream_resp = await client.send(upstream_req, stream=True)
    except (httpx.ConnectError, httpx.TimeoutException, httpx.NetworkError) as exc:
        if owns_client:
            await client.aclose()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Service Unavailable: AI stream upstream unreachable",
        ) from exc

    if upstream_resp.status_code != status.HTTP_200_OK:
        body = await upstream_resp.aread()
        media_type = upstream_resp.headers.get("content-type", "application/json")
        await upstream_resp.aclose()
        if owns_client:
            await client.aclose()
        return Response(content=body, status_code=upstream_resp.status_code, media_type=media_type)

    content_type = upstream_resp.headers.get(
        "content-type", "multipart/x-mixed-replace; boundary=frame"
    )

    async def _stream_body():
        try:
            async for chunk in upstream_resp.aiter_raw():
                if await request.is_disconnected():
                    break
                if chunk:
                    yield chunk
        finally:
            await upstream_resp.aclose()
            if owns_client:
                await client.aclose()

    return StreamingResponse(
        _stream_body(),
        status_code=status.HTTP_200_OK,
        media_type=content_type,
        headers={"Cache-Control": "no-store, no-cache, must-revalidate"},
    )


@router.post(
    "/api/v1/ai/cameras/{camera_id}/start",
    tags=["AI Service - Cameras"],
    summary="Start AI inference pipeline for an authorized camera",
)
async def proxy_ai_camera_start(
    request: Request,
    camera_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    _check_path_security(request, f"cameras/{camera_id}/start")
    canonical_camera_id = await resolve_camera_access(
        camera_id,
        request,
        locked_detail="Forbidden: AI camera control is restricted pending camera-to-farm resolver",
    )
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path=f"/api/v1/ai/cameras/{canonical_camera_id}/start",
        timeout=settings.ai_timeout_seconds,
    )


@router.post(
    "/api/v1/ai/cameras/{camera_id}/stop",
    tags=["AI Service - Cameras"],
    summary="Stop AI inference pipeline for an authorized camera",
)
async def proxy_ai_camera_stop(
    request: Request,
    camera_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    _check_path_security(request, f"cameras/{camera_id}/stop")
    canonical_camera_id = await resolve_camera_access(
        camera_id,
        request,
        locked_detail="Forbidden: AI camera control is restricted pending camera-to-farm resolver",
    )
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path=f"/api/v1/ai/cameras/{canonical_camera_id}/stop",
        timeout=settings.ai_timeout_seconds,
    )


@router.post(
    "/api/v1/ai/cameras/{camera_id}/frame",
    tags=["AI Service - Cameras"],
    summary="Push a single JPEG frame from browser webcam to AI inference pipeline",
)
async def proxy_ai_camera_frame(
    request: Request,
    camera_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    _check_path_security(request, f"cameras/{camera_id}/frame")
    canonical_camera_id = await resolve_camera_access(
        camera_id,
        request,
        locked_detail="Forbidden: AI camera frame push is restricted pending camera-to-farm resolver",
    )
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path=f"/api/v1/ai/cameras/{canonical_camera_id}/frame",
        timeout=settings.ai_timeout_seconds,
    )


# INT02 / INT05: interactive AI camera sessions (DEMO_VIDEO / SAMPLE_15S / LOCAL_CAMERA / UPLOADED_VIDEO)
MAX_AI_FRAME_BYTES = 1_500_000
MAX_AI_VIDEO_BYTES = 64 * 1024 * 1024


async def _resolve_camera_context(camera_id: str, request: Request) -> Dict[str, Optional[str]]:
    """Authorise the caller for the camera, then read farm/zone AUTHORITATIVELY from Management."""
    canonical_camera_id = await resolve_camera_access(camera_id, request)
    client = getattr(request.app.state, "http_client", None)
    owns_client = client is None
    if owns_client:
        client = httpx.AsyncClient()
    try:
        resp = await client.get(
            f"{settings.management_service_url.rstrip('/')}/api/cameras/{canonical_camera_id}",
            headers={
                "Authorization": f"Bearer {getattr(request.state, 'raw_token', '')}",
                "X-Correlation-ID": getattr(request.state, "correlation_id", "unknown-cid"),
                "Accept": "application/json",
            },
            timeout=settings.management_timeout_seconds,
        )
    except (httpx.ConnectError, httpx.TimeoutException, httpx.NetworkError) as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Service Unavailable: Management unreachable") from exc
    finally:
        if owns_client:
            await client.aclose()
    if resp.status_code != status.HTTP_200_OK:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Camera metadata could not be resolved")
    data = resp.json() if resp.content else {}
    farm_id = str(data.get("farm_id") or data.get("farmId") or "").strip() or None
    zone_id = str(data.get("zone_id") or data.get("zoneId") or "").strip() or None
    if not farm_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Camera is not bound to a farm")
    return {"cameraId": canonical_camera_id, "farmId": farm_id, "zoneId": zone_id}


async def _ai_internal_post(request: Request, path: str, json_body: Optional[Dict[str, Any]] = None) -> Response:
    client = getattr(request.app.state, "http_client", None)
    owns_client = client is None
    if owns_client:
        client = httpx.AsyncClient()
    try:
        resp = await client.post(
            f"{settings.ai_service_url.rstrip('/')}{path}",
            json=json_body,
            headers={
                **internal_service_headers_for(settings.ai_service_url),
                "X-Correlation-ID": getattr(request.state, "correlation_id", "unknown-cid"),
            },
            timeout=settings.ai_timeout_seconds,
        )
    except (httpx.ConnectError, httpx.TimeoutException, httpx.NetworkError) as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Service Unavailable: AI Service unreachable") from exc
    finally:
        if owns_client:
            await client.aclose()
    try:
        content = resp.json()
    except ValueError:
        content = {"detail": resp.text[:200]}
    return JSONResponse(status_code=resp.status_code, content=content)


@router.post(
    "/api/v1/ai/cameras/{camera_id}/session",
    tags=["AI Service - Camera Sessions (INT02/INT05)"],
    summary="Start a DEMO_VIDEO, SAMPLE_15S or LOCAL_CAMERA AI session for an authorised camera",
)
async def proxy_ai_camera_session_start(
    request: Request,
    camera_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER", "TECHNICIAN")),
) -> Response:
    _check_path_security(request, f"cameras/{camera_id}/session")
    try:
        body = await request.json()
    except Exception:
        body = None
    mode = body.get("mode") if isinstance(body, dict) else None
    if mode not in ("DEMO_VIDEO", "SAMPLE_15S", "LOCAL_CAMERA") or (isinstance(body, dict) and set(body.keys()) - {"mode"}):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Body must be exactly {\"mode\": \"DEMO_VIDEO\" | \"SAMPLE_15S\" | \"LOCAL_CAMERA\"}",
        )
    ctx = await _resolve_camera_context(camera_id, request)
    return await _ai_internal_post(
        request,
        f"/api/v1/ai/cameras/{ctx['cameraId']}/sessions",
        {"mode": mode, "farmId": ctx["farmId"], "zoneId": ctx["zoneId"]},
    )


@router.get(
    "/api/v1/ai/cameras/{camera_id}/frame.jpg",
    tags=["AI Service - Camera Sessions (INT05)"],
    summary="Get latest JPEG frame for an authorised camera (header-authenticated, no query JWT)",
)
async def proxy_ai_camera_frame_jpeg(
    request: Request,
    camera_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER", "TECHNICIAN")),
) -> Response:
    _check_path_security(request, f"cameras/{camera_id}/frame.jpg")
    canonical_camera_id = await resolve_camera_access(
        camera_id,
        request,
        locked_detail="Forbidden: AI camera frame access is restricted pending camera-to-farm resolver",
    )
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path=f"/api/v1/ai/cameras/{canonical_camera_id}/frame.jpg",
        timeout=settings.ai_timeout_seconds,
        canonical_query="",
    )


@router.post(
    "/api/v1/ai/cameras/{camera_id}/filter",
    tags=["AI Service - Camera Sessions (INT05)"],
    summary="Toggle live strict anti-noise filter mode for an authorised camera",
)
async def proxy_ai_camera_filter(
    request: Request,
    camera_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER", "TECHNICIAN")),
) -> Response:
    _check_path_security(request, f"cameras/{camera_id}/filter")
    try:
        body = await request.json()
    except Exception:
        body = None
    if not isinstance(body, dict) or not isinstance(body.get("strict"), bool) or (set(body.keys()) - {"strict"}):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Body must be exactly {\"strict\": true | false}",
        )
    canonical_camera_id = await resolve_camera_access(camera_id, request)
    return await _ai_internal_post(
        request,
        f"/api/v1/ai/cameras/{canonical_camera_id}/filter",
        {"strict": body["strict"]},
    )


@router.post(
    "/api/v1/ai/cameras/{camera_id}/session/stop",
    tags=["AI Service - Camera Sessions (INT02)"],
    summary="Stop the AI session of an authorised camera",
)
async def proxy_ai_camera_session_stop(
    request: Request,
    camera_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER", "TECHNICIAN")),
) -> Response:
    _check_path_security(request, f"cameras/{camera_id}/session/stop")
    canonical_camera_id = await resolve_camera_access(camera_id, request)
    return await _ai_internal_post(request, f"/api/v1/ai/cameras/{canonical_camera_id}/stop")


@router.post(
    "/api/v1/ai/cameras/{camera_id}/frames",
    tags=["AI Service - Camera Sessions (INT02)"],
    summary="Push one webcam frame (JPEG/PNG) into the camera's LOCAL_CAMERA session",
)
async def proxy_ai_camera_frames_ingest(
    request: Request,
    camera_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER", "TECHNICIAN")),
) -> Response:
    _check_path_security(request, f"cameras/{camera_id}/frames")
    ctype = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
    if ctype not in ("image/jpeg", "image/png"):
        raise HTTPException(status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail="Frames must be image/jpeg or image/png")
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_AI_FRAME_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Frame too large")
    canonical_camera_id = await resolve_camera_access(camera_id, request)
    body = await request.body()
    if len(body) > MAX_AI_FRAME_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Frame too large")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path=f"/api/v1/ai/cameras/{canonical_camera_id}/frames",
        timeout=settings.ai_timeout_seconds,
    )


@router.post(
    "/api/v1/ai/cameras/{camera_id}/video",
    tags=["AI Service - Camera Sessions (INT02)"],
    summary="Upload a local MP4 video for real AI inference on an authorised camera",
)
async def proxy_ai_camera_video_upload(
    request: Request,
    camera_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER", "TECHNICIAN")),
) -> Response:
    _check_path_security(request, f"cameras/{camera_id}/video")
    ctype = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
    if ctype != "video/mp4":
        raise HTTPException(status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail="Chỉ hỗ trợ video MP4 (video/mp4)")
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_AI_VIDEO_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Video vượt giới hạn 64 MB")
    ctx = await _resolve_camera_context(camera_id, request)

    async def capped_body():
        sent = 0
        async for chunk in request.stream():
            sent += len(chunk)
            if sent > MAX_AI_VIDEO_BYTES:
                raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Video vượt giới hạn 64 MB")
            yield chunk

    params = {"farmId": ctx["farmId"]}
    if ctx["zoneId"]:
        params["zoneId"] = ctx["zoneId"]
    client = getattr(request.app.state, "http_client", None)
    owns_client = client is None
    if owns_client:
        client = httpx.AsyncClient()
    try:
        resp = await client.post(
            f"{settings.ai_service_url.rstrip('/')}/api/v1/ai/cameras/{ctx['cameraId']}/uploads",
            params=params,
            content=capped_body(),
            headers={
                **internal_service_headers_for(settings.ai_service_url),
                "Content-Type": "video/mp4",
                "X-Correlation-ID": getattr(request.state, "correlation_id", "unknown-cid"),
            },
            timeout=httpx.Timeout(120.0, connect=5.0),
        )
    except (httpx.ConnectError, httpx.TimeoutException, httpx.NetworkError) as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Service Unavailable: AI Service unreachable") from exc
    finally:
        if owns_client:
            await client.aclose()
    try:
        content = resp.json()
    except ValueError:
        content = {"detail": resp.text[:200]}
    return JSONResponse(status_code=resp.status_code, content=content)


@router.get(
    "/api/v1/ai/farms/{farm_id}/events",
    tags=["AI Service - Events (INT02)"],
    summary="Recent AI events of one authorised farm",
)
async def proxy_ai_farm_events(
    request: Request,
    farm_id: str,
    limit: int = Query(default=20, ge=1, le=100),
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER", "TECHNICIAN")),
) -> Response:
    _check_path_security(request, f"farms/{farm_id}/events")
    canonical_farm_id = await resolve_farm_access(farm_id, request)
    client = getattr(request.app.state, "http_client", None)
    owns_client = client is None
    if owns_client:
        client = httpx.AsyncClient()
    try:
        resp = await client.get(
            f"{settings.ai_service_url.rstrip('/')}/api/v1/ai/events",
            params={"farmId": canonical_farm_id, "limit": limit},
            headers={
                **internal_service_headers_for(settings.ai_service_url),
                "X-Correlation-ID": getattr(request.state, "correlation_id", "unknown-cid"),
            },
            timeout=settings.ai_timeout_seconds,
        )
    except (httpx.ConnectError, httpx.TimeoutException, httpx.NetworkError) as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Service Unavailable: AI Service unreachable") from exc
    finally:
        if owns_client:
            await client.aclose()
    if resp.status_code != status.HTTP_200_OK:
        return JSONResponse(status_code=status.HTTP_502_BAD_GATEWAY, content={"detail": "AI events unavailable"})
    events = resp.json() if resp.content else []
    safe = [e for e in events if isinstance(e, dict) and str(e.get("farmId") or "") == canonical_farm_id]
    return JSONResponse(status_code=status.HTTP_200_OK, content=safe)


class _AsyncUpstreamWS:
    """Minimal RFC 6455 asyncio WebSocket client using Python stdlib only."""

    def __init__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        self.reader = reader
        self.writer = writer

    @classmethod
    async def connect(cls, ws_url: str) -> "_AsyncUpstreamWS":
        parsed = urllib.parse.urlparse(ws_url)
        host = parsed.hostname or "ai-service"
        port = parsed.port or (443 if parsed.scheme == "wss" else 80)
        path = parsed.path or "/"
        if parsed.query:
            path = f"{path}?{parsed.query}"

        ssl_ctx = None
        if parsed.scheme == "wss":
            import ssl
            ssl_ctx = ssl.create_default_context()

        reader, writer = await asyncio.open_connection(host, port, ssl=ssl_ctx)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        handshake = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        )
        writer.write(handshake.encode("ascii"))
        await writer.drain()

        status_line = await reader.readline()
        if b"101" not in status_line:
            writer.close()
            raise ConnectionError(f"WebSocket handshake failed: {status_line!r}")

        expected_accept = base64.b64encode(
            hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode("ascii")).digest()
        ).decode("ascii")
        accept_ok = False
        while True:
            line = await reader.readline()
            if line in (b"\r\n", b"\n", b""):
                break
            if line.lower().startswith(b"sec-websocket-accept:"):
                val = line.split(b":", 1)[1].strip().decode("ascii")
                accept_ok = val == expected_accept
        if not accept_ok:
            writer.close()
            raise ConnectionError("Invalid Sec-WebSocket-Accept from upstream")
        return cls(reader, writer)

    async def send_frame(self, opcode: int, payload: bytes) -> None:
        mask_key = os.urandom(4)
        length = len(payload)
        header = bytearray([0x80 | (opcode & 0x0F)])
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", length))
        header.extend(mask_key)
        masked = bytes(b ^ mask_key[i % 4] for i, b in enumerate(payload))
        self.writer.write(bytes(header) + masked)
        await self.writer.drain()

    async def send_text(self, text: str) -> None:
        await self.send_frame(0x1, text.encode("utf-8"))

    async def recv_message(self) -> Optional[str]:
        while True:
            b1, b2 = await self.reader.readexactly(2)
            opcode = b1 & 0x0F
            masked = bool(b2 & 0x80)
            length = b2 & 0x7F
            if length == 126:
                (length,) = struct.unpack("!H", await self.reader.readexactly(2))
            elif length == 127:
                (length,) = struct.unpack("!Q", await self.reader.readexactly(8))
            mask_key = await self.reader.readexactly(4) if masked else b""
            payload = await self.reader.readexactly(length)
            if masked:
                payload = bytes(b ^ mask_key[i % 4] for i, b in enumerate(payload))

            if opcode == 0x8:  # Close
                return None
            if opcode == 0x9:  # Ping -> Pong
                await self.send_frame(0xA, payload)
                continue
            if opcode == 0xA:  # Pong
                continue
            if opcode in (0x1, 0x2):
                return payload.decode("utf-8", errors="replace")

    async def close(self) -> None:
        try:
            await self.send_frame(0x8, b"")
        except Exception:
            pass
        try:
            self.writer.close()
        except Exception:
            pass


async def _authenticate_and_relay_ws(
    websocket: WebSocket,
    upstream_ws_url: str,
    token: Optional[str],
    camera_id: Optional[str] = None,
) -> None:
    """Authenticate WebSocket via ?token= or Bearer header, optionally check camera access, and relay."""
    raw_token = (token or "").strip()
    if not raw_token:
        auth_header = websocket.headers.get("authorization", "")
        if auth_header.lower().startswith("bearer "):
            raw_token = auth_header.split(" ", 1)[1].strip()

    correlation_id = websocket.headers.get("x-correlation-id", "ws-proxy")
    try:
        user_info = await authenticate_raw_token(
            token=raw_token,
            app=websocket.app,
            correlation_id=correlation_id,
        )
    except HTTPException:
        await websocket.close(code=1008)
        return

    user_roles = user_info.get("roles") or []
    if not any(r in ("ADMIN", "FARM_OWNER", "TECHNICIAN") for r in user_roles):
        await websocket.close(code=1008)
        return

    websocket.state.user = user_info
    websocket.state.raw_token = raw_token
    websocket.state.correlation_id = correlation_id

    if camera_id and camera_id.strip():
        try:
            canonical_camera_id = await resolve_camera_access(
                camera_id.strip(),
                websocket,
                locked_detail="Forbidden: AI WebSocket access denied for camera",
            )
            upstream_ws_url = f"{upstream_ws_url}?{urllib.parse.urlencode({'cameraId': canonical_camera_id})}"
        except HTTPException:
            await websocket.close(code=1008)
            return

    await websocket.accept()

    try:
        upstream = await _AsyncUpstreamWS.connect(upstream_ws_url)
    except Exception as exc:
        logger.warning("Failed to connect upstream WebSocket (%s): %s", upstream_ws_url, exc)
        await websocket.close(code=1011)
        return

    async def _client_to_upstream() -> None:
        try:
            while True:
                msg = await websocket.receive_text()
                await upstream.send_text(msg)
        except WebSocketDisconnect:
            pass
        except Exception:
            pass

    async def _upstream_to_client() -> None:
        try:
            while True:
                msg = await upstream.recv_message()
                if msg is None:
                    break
                await websocket.send_text(msg)
        except Exception:
            pass

    task_c2u = asyncio.create_task(_client_to_upstream())
    task_u2c = asyncio.create_task(_upstream_to_client())
    try:
        _, pending = await asyncio.wait(
            [task_c2u, task_u2c],
            return_when=asyncio.FIRST_COMPLETED,
        )
        for t in pending:
            t.cancel()
    finally:
        await upstream.close()
        try:
            await websocket.close()
        except Exception:
            pass


@router.websocket("/ws/ai")
async def proxy_ai_websocket(
    websocket: WebSocket,
    cameraId: Optional[str] = Query(default=None),
    token: Optional[str] = Query(default=None),
) -> None:
    """Authenticated WebSocket relay to AI Service `/ws/ai`."""
    base_ws = settings.ai_service_url.rstrip("/").replace("https://", "wss://").replace("http://", "ws://")
    await _authenticate_and_relay_ws(
        websocket=websocket,
        upstream_ws_url=f"{base_ws}/ws/ai",
        token=token,
        camera_id=cameraId,
    )


@router.websocket("/ws/telemetry")
async def proxy_iot_telemetry_websocket(
    websocket: WebSocket,
    token: Optional[str] = Query(default=None),
) -> None:
    """Authenticated WebSocket relay to IoT Service `/ws/iot`."""
    base_ws = settings.iot_service_url.rstrip("/").replace("https://", "wss://").replace("http://", "ws://")
    await _authenticate_and_relay_ws(
        websocket=websocket,
        upstream_ws_url=f"{base_ws}/ws/iot",
        token=token,
    )


@router.post(
    "/api/v1/ai/audio/analyze",
    tags=["AI Service - Audio"],
    summary="Analyze WAV audio clip for swiftlet speaker silence or abnormal noise",
)
async def proxy_ai_audio_analyze(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    _check_path_security(request, "audio/analyze")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path="/api/v1/ai/audio/analyze",
        timeout=settings.ai_timeout_seconds,
    )


@router.get(
    "/api/v1/ai/events",
    tags=["AI Service - Events (Locked)"],
    summary="Get AI detection events (Locked for non-admin)",
)
async def proxy_ai_events(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """AI events endpoint is locked for non-admins pending event-to-farm resolver."""
    _check_path_security(request, "events")
    roles = current_user.get("roles") or []
    farm_id = extract_param_safe(request, ["farm_id", "farmId"])

    if farm_id and "ADMIN" not in roles:
        # Check authorization if supplied, but fail closed regardless for cross-tenant or unverified events
        await resolve_farm_access(farm_id, request)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: AI detection events endpoint is locked pending event-to-farm resolver",
        )
    elif "ADMIN" not in roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: AI detection events endpoint is locked pending event-to-farm resolver",
        )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path="/api/v1/ai/events",
        timeout=settings.ai_timeout_seconds,
    )


@router.get(
    "/api/v1/ai/events/{event_id}",
    tags=["AI Service - Events (Locked)"],
    summary="Get single AI detection event by ID (Locked for non-admin)",
)
async def proxy_ai_event_detail(
    request: Request,
    event_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """AI event detail by ID. Locked for non-admins pending event-to-farm resolver."""
    _check_path_security(request, f"events/{event_id}")
    roles = current_user.get("roles") or []
    if "ADMIN" not in roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: AI detection event detail is locked pending event-to-farm resolver",
        )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path=f"/api/v1/ai/events/{event_id}",
        timeout=settings.ai_timeout_seconds,
    )


@router.get(
    "/api/v1/ai/snapshots/{snapshot_path:path}",
    tags=["AI Service - Snapshots (Locked)"],
    summary="Get AI snapshot image (Locked for non-admin)",
)
async def proxy_ai_snapshots_locked(
    request: Request,
    snapshot_path: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Camera snapshot endpoints are locked for non-admins pending camera-to-farm resolver."""
    _check_path_security(request, f"snapshots/{snapshot_path}")
    roles = current_user.get("roles") or []
    if "ADMIN" not in roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Camera snapshot access is temporarily locked pending camera-to-farm resolver",
        )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.ai_service_url,
        upstream_path=f"/api/v1/ai/snapshots/{snapshot_path}",
        timeout=settings.ai_timeout_seconds,
    )


# =============================================================================
# 4. Notification Service Routes (/api/v1/alerts/*, /api/v1/notifications/*, /api/v1/devices/*)
# =============================================================================

@router.get(
    "/api/v1/alerts",
    tags=["Notification - Alerts"],
    summary="List alerts with mandatory farm scoping for non-admins",
)
async def proxy_alerts_root(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """List alerts. Non-admins must provide farmId / farm_id."""
    _check_path_security(request, "")
    roles = current_user.get("roles") or []
    farm_id = extract_param_safe(request, ["farmId", "farm_id"])

    canonical_farm_id = None
    if farm_id:
        canonical_farm_id = await resolve_farm_access(farm_id, request)
    elif "ADMIN" not in roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: 'farmId' parameter required for non-admin users to prevent cross-tenant exposure",
        )

    # Canonicalize query: ensure upstream Notification receives canonical farmId
    query_dict = dict(request.query_params)
    query_dict.pop("farm_id", None)
    if canonical_farm_id:
        query_dict["farmId"] = canonical_farm_id
    canonical_qs = urllib.parse.urlencode(query_dict)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.notification_service_url,
        upstream_path="/api/v1/alerts",
        timeout=settings.notification_timeout_seconds,
        canonical_query=canonical_qs,
    )


@router.get(
    "/api/v1/alerts/{alert_id}",
    tags=["Notification - Alerts"],
    summary="Get alert by ID with authorization",
)
async def proxy_alert_detail(
    request: Request,
    alert_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Single alert detail with authoritative alert ownership resolution."""
    _check_path_security(request, alert_id)
    await resolve_alert_access(
        alert_id,
        request,
        locked_detail="Forbidden: Direct alert access by ID is locked pending alert-to-farm resolver",
    )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.notification_service_url,
        upstream_path=f"/api/v1/alerts/{alert_id}",
        timeout=settings.notification_timeout_seconds,
    )


@router.post(
    "/api/v1/alerts/{alert_id}/acknowledge",
    tags=["Notification - Alerts"],
    summary="Acknowledge alert by ID with authorization",
)
async def proxy_alert_ack_locked(
    request: Request,
    alert_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Alert acknowledgement by ID with authoritative alert ownership resolution."""
    _check_path_security(request, f"{alert_id}/acknowledge")
    await resolve_alert_access(
        alert_id,
        request,
        locked_detail="Forbidden: Direct alert acknowledgement by ID is temporarily locked pending alert-to-farm resolver",
    )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.notification_service_url,
        upstream_path=f"/api/v1/alerts/{alert_id}/acknowledge",
        timeout=settings.notification_timeout_seconds,
    )


@router.post(
    "/api/v1/alerts/{alert_id}/resolve",
    tags=["Notification - Alerts"],
    summary="Resolve alert by ID with authorization",
)
async def proxy_alert_resolve_locked(
    request: Request,
    alert_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Alert resolution by ID with authoritative alert ownership resolution."""
    _check_path_security(request, f"{alert_id}/resolve")
    await resolve_alert_access(
        alert_id,
        request,
        locked_detail="Forbidden: Direct alert resolution by ID is temporarily locked pending alert-to-farm resolver",
    )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.notification_service_url,
        upstream_path=f"/api/v1/alerts/{alert_id}/resolve",
        timeout=settings.notification_timeout_seconds,
    )


@router.get(
    "/api/v1/notifications",
    tags=["Notification - Items"],
    summary="List notifications with strict caller identity scoping",
)
async def proxy_notifications_root(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """List notifications. Requires caller's own userId (alertId-only queries forbidden for non-admins)."""
    _check_path_security(request, "")
    verify_notification_user_query(request, current_user)

    # Notification scopes by the forwarded JWT and only consumes these two filters.
    query_dict = {}
    limit = request.query_params.get("limit")
    if limit is not None:
        try:
            parsed_limit = int(limit)
        except ValueError as error:
            raise HTTPException(status_code=400, detail="Invalid notification limit") from error
        if not 1 <= parsed_limit <= 100:
            raise HTTPException(status_code=400, detail="Invalid notification limit")
        query_dict["limit"] = parsed_limit
    unread_only = request.query_params.get("unread_only")
    if unread_only is not None:
        query_dict["unread_only"] = unread_only
    canonical_qs = urllib.parse.urlencode(query_dict)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.notification_service_url,
        # INT05-R3: Notification Service serves /api/notifications and scopes by the forwarded JWT
        upstream_path="/api/notifications",
        timeout=settings.notification_timeout_seconds,
        canonical_query=canonical_qs,
    )


@router.post(
    "/api/v1/notifications/read-all",
    tags=["Notification - Items"],
    summary="Mark all of the CALLER's notifications as read",
)
async def proxy_notifications_read_all(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """INT03/INT04: user-scoped resolver = Notification Service itself (user from the bearer token;
    UPDATE ... WHERE user_id = caller). No body/user id from the client is forwarded."""
    _check_path_security(request, "read-all")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.notification_service_url,
        upstream_path="/api/notifications/read-all",
        timeout=settings.notification_timeout_seconds,
        canonical_query="",
    )


@router.post(
    "/api/v1/notifications/{notification_id}/read",
    tags=["Notification - Items"],
    summary="Mark one of the CALLER's notifications as read",
)
async def proxy_notifications_item_read(
    request: Request,
    notification_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """INT03/INT04: Notification Service only updates the row when it belongs to the token's user
    (another user's id -> 404). Ids must be UUIDs."""
    _check_path_security(request, f"{notification_id}/read")
    try:
        canonical_id = str(uuid.UUID(notification_id))
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid notification id")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.notification_service_url,
        upstream_path=f"/api/notifications/{canonical_id}/read",
        timeout=settings.notification_timeout_seconds,
        canonical_query="",
    )


@router.post(
    "/api/v1/notifications/fcm-tokens",
    tags=["Notification - User Devices"],
    summary="Register caller's FCM web/mobile push token (user derived from JWT)",
)
async def proxy_notifications_fcm_tokens_post(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """INT03-R2 (Inherited from INT04): Register FCM token for the authenticated caller only."""
    _check_path_security(request, "")
    await verify_fcm_device_registration(request, current_user)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.notification_service_url,
        upstream_path="/api/notifications/fcm-tokens",
        timeout=settings.notification_timeout_seconds,
        canonical_query="",
    )


@router.delete(
    "/api/v1/notifications/fcm-tokens",
    tags=["Notification - User Devices"],
    summary="Unregister caller's FCM push token (logout / opt-out)",
)
async def proxy_notifications_fcm_tokens_delete(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """INT03-R2 (Inherited from INT04): Unregister FCM token for the authenticated caller only."""
    _check_path_security(request, "")
    await verify_fcm_device_registration(request, current_user)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.notification_service_url,
        upstream_path="/api/notifications/fcm-tokens",
        timeout=settings.notification_timeout_seconds,
        canonical_query="",
    )


@router.post(
    "/api/v1/devices",
    tags=["Notification - User Devices"],
    summary="Register user FCM device with identity validation",
)
async def proxy_notif_devices_post(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Ensures caller cannot register FCM device tokens for another user (checks userId and user_id)."""
    _check_path_security(request, "")
    await verify_fcm_device_registration(request, current_user)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.notification_service_url,
        upstream_path="/api/v1/devices",
        timeout=settings.notification_timeout_seconds,
    )


@router.get(
    "/api/v1/devices",
    tags=["Notification - User Devices (Blocked)"],
    summary="List user registered notification devices (Blocked: Upstream does not implement GET)",
)
async def proxy_notif_devices_get(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """List registered devices for caller.

    BLOCKED / NOT IMPLEMENTED UPSTREAM:
    Upstream Notification Service (app/api/devices.py) only implements POST (registration)
    and DELETE (unregistration). Listing user devices is not implemented in upstream API.
    """
    _check_path_security(request, "")
    target_user_id = extract_param_safe(request, ["userId", "user_id"])
    caller_id = str(current_user.get("id") or current_user.get("sub", "")).strip()
    roles = current_user.get("roles") or []

    if target_user_id and target_user_id != caller_id and "ADMIN" not in roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot list notification devices for another user",
        )

    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="NOT_IMPLEMENTED: Device registration listing is not supported by upstream Notification Service.",
    )


@router.delete(
    "/api/v1/devices/{device_id}",
    tags=["Notification - User Devices (Locked)"],
    summary="Delete device registration by ID (Locked for non-admin)",
)
async def proxy_notif_devices_delete(
    request: Request,
    device_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Direct deletion of device registration by opaque ID is fail-closed for non-admins."""
    _check_path_security(request, device_id)
    roles = current_user.get("roles") or []
    if "ADMIN" not in roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Direct notification device mutation by ID is temporarily locked",
        )

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.notification_service_url,
        upstream_path=f"/api/v1/devices/{device_id}",
        timeout=settings.notification_timeout_seconds,
    )


# =============================================================================
# 5. Analytics Service Routes (CP9 Target - /api/v1/analytics/*)
# =============================================================================

@router.get(
    "/api/v1/analytics/farms/{farm_id}/summary",
    tags=["Analytics Service"],
    summary="Get farm analytics summary (Farm-scoped)",
)
async def proxy_analytics_farm_summary(
    request: Request,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Farm-scoped analytics summary requires farm authorization."""
    _check_path_security(request, f"farms/{farm_id}/summary")
    canonical_farm_id = await resolve_farm_access(farm_id, request)

    # Analytics Service deployment check (fail-closed)
    if not settings.analytics_service_deployed:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="SERVICE_NOT_DEPLOYED: Analytics Service is not yet deployed",
        )

    # Strictly allowlist parameters and apply standard URL encoding
    query_dict: dict[str, str] = {}
    period = request.query_params.get("period")
    if period:
        query_dict["period"] = period
    canonical_qs = urllib.parse.urlencode(query_dict)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.analytics_service_url,
        upstream_path=f"/api/v1/analytics/farms/{canonical_farm_id}/summary",
        timeout=settings.analytics_timeout_seconds,
        canonical_query=canonical_qs,
    )


@router.get(
    "/api/v1/analytics/farms/{farm_id}/trends",
    tags=["Analytics Service"],
    summary="Get farm analytics trends (Farm-scoped)",
)
async def proxy_analytics_farm_trends(
    request: Request,
    farm_id: str,
    current_user: Dict[str, Any] = Depends(require_any_authenticated),
) -> Response:
    """Farm-scoped analytics trends requires farm authorization."""
    _check_path_security(request, f"farms/{farm_id}/trends")
    canonical_farm_id = await resolve_farm_access(farm_id, request)

    # Analytics Service deployment check (fail-closed)
    if not settings.analytics_service_deployed:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="SERVICE_NOT_DEPLOYED: Analytics Service is not yet deployed",
        )

    # Strictly allowlist parameters and apply standard URL encoding
    query_dict = {}
    period = request.query_params.get("period")
    if period:
        query_dict["period"] = period
    zone_id = request.query_params.get("zone_id")
    if zone_id:
        query_dict["zone_id"] = zone_id
    metric = request.query_params.get("metric")
    if metric:
        query_dict["metric"] = metric
    canonical_qs = urllib.parse.urlencode(query_dict)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.analytics_service_url,
        upstream_path=f"/api/v1/analytics/farms/{canonical_farm_id}/trends",
        timeout=settings.analytics_timeout_seconds,
        canonical_query=canonical_qs,
    )


@router.get(
    "/api/v1/analytics/trends",
    tags=["Analytics Service"],
    summary="Get global analytics trends (Admin only)",
)
async def proxy_analytics_trends_global(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_admin),
) -> Response:
    """Global analytics trends without farm scoping is restricted to ADMIN."""
    _check_path_security(request, "trends")

    # Analytics Service deployment check (fail-closed)
    if not settings.analytics_service_deployed:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="SERVICE_NOT_DEPLOYED: Analytics Service is not yet deployed",
        )

    # Strictly allowlist parameters and apply standard URL encoding
    query_dict = {}
    period = request.query_params.get("period")
    if period:
        query_dict["period"] = period
    metric = request.query_params.get("metric")
    if metric:
        query_dict["metric"] = metric
    canonical_qs = urllib.parse.urlencode(query_dict)

    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.analytics_service_url,
        upstream_path="/api/v1/analytics/trends",
        timeout=settings.analytics_timeout_seconds,
        canonical_query=canonical_qs,
    )


# =============================================================================
# INT03-R1 (Inherited from INT04): Owner Inspection Requests
# Explicit routes only (default-deny preserved). Management re-checks farm
# ownership, technician assignment and state transitions; ids validated as UUID.
# =============================================================================

_INSPECTION_ACTIONS = {"accept", "start", "complete", "cancel", "assign"}


def _inspection_id_or_404(request_id: str) -> str:
    if not is_valid_uuid(request_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Inspection request not found")
    return str(uuid.UUID(request_id))


@router.get(
    "/api/inspection-requests",
    tags=["Management - Inspection Requests"],
    summary="List inspection requests visible to the caller (scoped by Management)",
)
async def proxy_inspection_requests_list(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER", "TECHNICIAN")),
) -> Response:
    _check_path_security(request, "inspection-requests")
    allowed = {"status", "farm_id", "unassigned", "limit"}
    pairs = [(k, v) for k, v in request.query_params.multi_items() if k in allowed]
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path="/api/inspection-requests",
        timeout=settings.management_timeout_seconds,
        canonical_query=urllib.parse.urlencode(pairs),
    )


@router.post(
    "/api/inspection-requests",
    tags=["Management - Inspection Requests"],
    summary="Farm Owner creates an inspection request for an owned, approved farm",
)
async def proxy_inspection_requests_create(
    request: Request,
    current_user: Dict[str, Any] = Depends(require_roles("FARM_OWNER")),
) -> Response:
    _check_path_security(request, "inspection-requests")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path="/api/inspection-requests",
        timeout=settings.management_timeout_seconds,
    )


@router.get(
    "/api/inspection-requests/{request_id}",
    tags=["Management - Inspection Requests"],
    summary="Inspection request detail with history (scoped by Management, 404 out of scope)",
)
async def proxy_inspection_request_detail(
    request: Request,
    request_id: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER", "TECHNICIAN")),
) -> Response:
    rid = _inspection_id_or_404(request_id)
    _check_path_security(request, f"inspection-requests/{rid}")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/inspection-requests/{rid}",
        timeout=settings.management_timeout_seconds,
    )


@router.post(
    "/api/inspection-requests/{request_id}/{action}",
    tags=["Management - Inspection Requests"],
    summary="Inspection request transition: accept|start|complete (Technician), cancel (Owner), assign (Admin)",
)
async def proxy_inspection_request_action(
    request: Request,
    request_id: str,
    action: str,
    current_user: Dict[str, Any] = Depends(require_roles("ADMIN", "FARM_OWNER", "TECHNICIAN")),
) -> Response:
    if action not in _INSPECTION_ACTIONS:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")
    roles = set(current_user.get("roles") or [])
    required = {
        "accept": "TECHNICIAN",
        "start": "TECHNICIAN",
        "complete": "TECHNICIAN",
        "cancel": "FARM_OWNER",
        "assign": "ADMIN",
    }[action]
    if required not in roles:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient role permissions")
    rid = _inspection_id_or_404(request_id)
    _check_path_security(request, f"inspection-requests/{rid}/{action}")
    return await proxy_handler.forward(
        request=request,
        upstream_base_url=settings.management_service_url,
        upstream_path=f"/api/inspection-requests/{rid}/{action}",
        timeout=settings.management_timeout_seconds,
    )
