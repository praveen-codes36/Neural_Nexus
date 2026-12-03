from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.auth import Permission, Role, RoleName, RolePermission
from app.permissions.catalog import DEFAULT_ROLE_PERMISSIONS, PERMISSION_DESCRIPTIONS


def ensure_rbac_seeded(db: Session) -> None:
    """Idempotently seed all 8 roles, permissions, and default role-permission mappings."""
    existing_perms = {
        p.code: p for p in db.scalars(select(Permission)).all()
    }
    for code, desc in PERMISSION_DESCRIPTIONS.items():
        if code not in existing_perms:
            perm = Permission(code=code, description=desc)
            db.add(perm)
            db.flush()
            existing_perms[code] = perm

    existing_roles = {r.name: r for r in db.scalars(select(Role)).all()}
    for role_name in RoleName:
        if role_name.value not in existing_roles:
            role = Role(name=role_name.value, description=f"{role_name.value} role")
            db.add(role)
            db.flush()
            existing_roles[role_name.value] = role

    for role_name, perm_codes in DEFAULT_ROLE_PERMISSIONS.items():
        role = existing_roles[role_name.value]
        current_perm_ids = set(
            db.scalars(
                select(RolePermission.permission_id).where(RolePermission.role_id == role.id)
            ).all()
        )
        for code in perm_codes:
            perm = existing_perms[code]
            if perm.id not in current_perm_ids:
                db.add(RolePermission(role_id=role.id, permission_id=perm.id))

    db.commit()
