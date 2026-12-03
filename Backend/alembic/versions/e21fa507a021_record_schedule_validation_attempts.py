"""record_schedule_validation_attempts

Revision ID: e21fa507a021
Revises: c4c1627c9f1d
Create Date: 2026-12-03 16:20:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e21fa507a021"
down_revision: str | Sequence[str] | None = "c4c1627c9f1d"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "schedule_validation_attempts",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("schedule_version_id", sa.Integer(), nullable=False),
        sa.Column("validated_by_user_id", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("report_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["schedule_version_id"],
            ["schedule_versions.id"],
            name="fk_schedule_validation_attempts_schedule_version_id_schedule_versions",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["validated_by_user_id"],
            ["users.id"],
            name="fk_schedule_validation_attempts_validated_by_user_id_users",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_schedule_validation_attempts"),
    )
    op.create_index(
        "ix_schedule_validation_attempts_version_created",
        "schedule_validation_attempts",
        ["schedule_version_id", "created_at"],
        unique=False,
    )
    op.execute(
        sa.text(
            """
            INSERT INTO schedule_validation_attempts
                (schedule_version_id, validated_by_user_id, status, report_json,
                 created_at, updated_at)
            SELECT id, NULL, validation_status, validation_report_json, created_at, updated_at
            FROM schedule_versions
            WHERE validation_status IN ('VALID', 'INVALID')
              AND CAST(validation_report_json AS TEXT) NOT IN ('{}', 'null')
            """
        )
    )


def downgrade() -> None:
    op.drop_index(
        "ix_schedule_validation_attempts_version_created",
        table_name="schedule_validation_attempts",
    )
    op.drop_table("schedule_validation_attempts")
