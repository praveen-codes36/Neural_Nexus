from typing import Any

from sqlalchemy.orm import Session

from app.models.audit import AuditLog

_SENSITIVE_KEYS = {
    "password",
    "password_hash",
    "new_password",
    "current_password",
    "refresh_token",
    "access_token",
    "token",
    "secret",
    "accessibility_notes",
    "date_of_birth",
    "dob",
    "verification_code",
}


def sanitize_audit_details(details: dict[str, Any] | None) -> dict[str, Any]:
    """Recursively redact sensitive keys from audit log payloads."""
    if not details:
        return {}
    sanitized: dict[str, Any] = {}
    for key, value in details.items():
        if key.lower() in _SENSITIVE_KEYS:
            sanitized[key] = "[REDACTED]"
        elif isinstance(value, dict):
            sanitized[key] = sanitize_audit_details(value)
        else:
            sanitized[key] = value
    return sanitized


def record_audit_event(
    db: Session,
    *,
    actor_user_id: int | None,
    actor_role: str,
    action: str,
    resource_type: str,
    resource_id: str | int | None = None,
    department_id: int | None = None,
    outcome: str = "SUCCESS",
    ip_address: str | None = None,
    details: dict[str, Any] | None = None,
    commit: bool = False,
) -> AuditLog:
    """Append an immutable audit log entry with PII/secret redaction."""
    entry = AuditLog(
        actor_user_id=actor_user_id,
        actor_role=actor_role,
        action=action,
        resource_type=resource_type,
        resource_id=str(resource_id) if resource_id is not None else None,
        department_id=department_id,
        outcome=outcome,
        ip_address=ip_address,
        details_json=sanitize_audit_details(details),
    )
    db.add(entry)
    if commit:
        db.commit()
        db.refresh(entry)
    return entry
