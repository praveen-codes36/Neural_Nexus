"""add_schedule_worker_leases

Revision ID: c4c1627c9f1d
Revises: b839d9d4e5ac
Create Date: 2026-12-03 15:55:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c4c1627c9f1d"
down_revision: str | Sequence[str] | None = "b839d9d4e5ac"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("schedule_runs", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("worker_lease_expires_at", sa.DateTime(timezone=True), nullable=True)
        )
        batch_op.add_column(
            sa.Column(
                "worker_attempts",
                sa.Integer(),
                server_default=sa.text("0"),
                nullable=False,
            )
        )
        batch_op.add_column(
            sa.Column("dispatch_requested_at", sa.DateTime(timezone=True), nullable=True)
        )


def downgrade() -> None:
    with op.batch_alter_table("schedule_runs", schema=None) as batch_op:
        batch_op.drop_column("worker_attempts")
        batch_op.drop_column("dispatch_requested_at")
        batch_op.drop_column("worker_lease_expires_at")
