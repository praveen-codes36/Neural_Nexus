from fastapi import status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit.logger import record_audit_event
from app.core.exceptions import AppError
from app.models.academic import Semester
from app.models.auth import User
from app.models.policy import PolicyConfig, PolicyRevision
from app.schemas.domain import (
    PolicyConfigResponse,
    PolicyConfigUpsert,
    PolicyRevisionResponse,
)


class PolicyService:
    """Institutional policy configuration and immutable revision history."""

    @staticmethod
    def get_policy(db: Session, semester_id: int) -> PolicyConfigResponse:
        policy = db.scalars(
            select(PolicyConfig).where(PolicyConfig.semester_id == semester_id)
        ).first()
        if policy is None:
            raise AppError(
                code="POLICY_NOT_FOUND",
                message="Policy configuration not found for this semester.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return PolicyConfigResponse.model_validate(policy, from_attributes=True)

    @staticmethod
    def upsert_policy(
        db: Session,
        *,
        actor: User,
        semester_id: int,
        payload: PolicyConfigUpsert,
    ) -> PolicyConfigResponse:
        if db.get(Semester, semester_id) is None:
            raise AppError(
                code="SEMESTER_NOT_FOUND",
                message="Semester not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        policy = db.scalars(
            select(PolicyConfig).where(PolicyConfig.semester_id == semester_id)
        ).first()
        data = payload.model_dump(exclude={"version"}, mode="json")

        if policy is None:
            policy = PolicyConfig(
                semester_id=semester_id, **payload.model_dump(exclude={"version"})
            )
            db.add(policy)
            db.flush()
            action = "POLICY_CREATED"
        else:
            if payload.version is not None and payload.version != policy.version:
                raise AppError(
                    code="OPTIMISTIC_LOCK_CONFLICT",
                    message=(
                        f"Version conflict: expected {payload.version}, "
                        f"but current version is {policy.version}."
                    ),
                    status_code=status.HTTP_409_CONFLICT,
                )
            for key, value in payload.model_dump(exclude={"version"}).items():
                setattr(policy, key, value)
            policy.version += 1
            action = "POLICY_UPDATED"

        revision = PolicyRevision(
            policy_config_id=policy.id,
            changed_by_user_id=actor.id,
            snapshot_json=data,
        )
        db.add(revision)
        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action=action,
            resource_type="policy_config",
            resource_id=policy.id,
        )
        db.commit()
        db.refresh(policy)
        return PolicyConfigResponse.model_validate(policy, from_attributes=True)

    @staticmethod
    def list_revisions(db: Session, semester_id: int) -> list[PolicyRevisionResponse]:
        policy = db.scalars(
            select(PolicyConfig).where(PolicyConfig.semester_id == semester_id)
        ).first()
        if policy is None:
            return []
        revs = db.scalars(
            select(PolicyRevision)
            .where(PolicyRevision.policy_config_id == policy.id)
            .order_by(PolicyRevision.id.desc())
        ).all()
        return [PolicyRevisionResponse.model_validate(r, from_attributes=True) for r in revs]
