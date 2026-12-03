"""add_schedule_repair_config

Revision ID: b839d9d4e5ac
Revises: e4dbefcee303
Create Date: 2026-12-03 15:40:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b839d9d4e5ac"
down_revision: Union[str, Sequence[str], None] = "e4dbefcee303"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("schedule_runs", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "repair_config_json",
                sa.JSON(),
                nullable=False,
                server_default=sa.text("'{}'"),
            )
        )


def downgrade() -> None:
    with op.batch_alter_table("schedule_runs", schema=None) as batch_op:
        batch_op.drop_column("repair_config_json")
