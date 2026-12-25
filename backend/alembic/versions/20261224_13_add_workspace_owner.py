"""Add workspace owners and close direct table access (ADR-0091).

A null owner means a trial workspace that anyone holding its ID may open.

Row level security has no policies, so Supabase's Data API roles read nothing.
The API connects as the tables' owner, which row level security does not limit.

Downgrading drops the owners: every account's workspace becomes an unowned one.

Revision ID: 20261224_13
Revises: 20261223_12
Create Date: 2026-12-24
"""

from alembic import op
import sqlalchemy as sa


revision = "20261224_13"
down_revision = "20261223_12"
branch_labels = None
depends_on = None

PROTECTED_TABLES = (
    "agent_run_budgets",
    "alembic_version",
    "care_events",
    "care_tasks",
    "gardens",
    "growing_areas",
    "health_records",
    "knowledge_chunks",
    "knowledge_sources",
    "planned_plantings",
    "plantings",
    "season_plans",
    "workspace_care_events",
    "workspace_care_tasks",
    "workspaces",
)


def set_row_level_security(action: str) -> None:
    if op.get_context().dialect.name != "postgresql":
        return
    for table in PROTECTED_TABLES:
        op.execute(f"ALTER TABLE {table} {action} ROW LEVEL SECURITY")


def upgrade() -> None:
    op.add_column("workspaces", sa.Column("owner_id", sa.String(36), nullable=True))
    op.create_index("ix_workspaces_owner_id", "workspaces", ["owner_id"], unique=True)
    set_row_level_security("ENABLE")


def downgrade() -> None:
    set_row_level_security("DISABLE")
    op.drop_index("ix_workspaces_owner_id", table_name="workspaces")
    op.drop_column("workspaces", "owner_id")
