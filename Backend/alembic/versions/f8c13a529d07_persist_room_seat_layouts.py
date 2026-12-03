"""persist_room_seat_layouts

Revision ID: f8c13a529d07
Revises: e21fa507a021
Create Date: 2026-12-03 16:40:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f8c13a529d07"
down_revision: str | Sequence[str] | None = "e21fa507a021"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("rooms", schema=None) as batch_op:
        batch_op.add_column(sa.Column("seat_layout_json", sa.JSON(), nullable=True))
    with op.batch_alter_table("schedule_versions", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "room_layout_snapshot_json",
                sa.JSON(),
                server_default=sa.text("'{}'"),
                nullable=False,
            )
        )


def downgrade() -> None:
    with op.batch_alter_table("schedule_versions", schema=None) as batch_op:
        batch_op.drop_column("room_layout_snapshot_json")
    with op.batch_alter_table("rooms", schema=None) as batch_op:
        batch_op.drop_column("seat_layout_json")
