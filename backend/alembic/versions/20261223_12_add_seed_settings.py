"""Add the Seeds page's settings to a workspace (ADR-0090).

The care type column is a plain string, so the new "sowing" type needs no schema change.

Downgrading drops the settings. Sowing records stay, but the previous app version does
not accept them.

Revision ID: 20261223_12
Revises: 20261121_11
Create Date: 2026-12-23
"""

from alembic import op
import sqlalchemy as sa


revision = "20261223_12"
down_revision = "20261121_11"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("workspaces", sa.Column("seed_settings", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("workspaces", "seed_settings")
