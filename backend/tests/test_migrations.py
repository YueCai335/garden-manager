import re
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text

from app import models  # noqa: F401  (registers every table)
from app.database import Base


def test_migrations_create_garden_operations_schema_and_plant_identity_fields(tmp_path):
    database_path = tmp_path / "garden.db"
    config = Config(str(Path(__file__).parents[1] / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", f"sqlite+pysqlite:///{database_path}")

    command.upgrade(config, "head")

    inspector = inspect(create_engine(f"sqlite+pysqlite:///{database_path}"))
    assert {"workspaces", "gardens", "growing_areas", "plantings", "season_plans", "planned_plantings", "care_events", "care_tasks", "health_records", "knowledge_sources", "knowledge_chunks"} <= set(inspector.get_table_names())
    assert {"plant_type", "variety"} <= {column["name"] for column in inspector.get_columns("plantings")}
    assert {"revision", "owner_id"} <= {column["name"] for column in inspector.get_columns("workspaces")}


def test_migrations_seed_the_public_agent_run_budget(tmp_path):
    database_path = tmp_path / "garden.db"
    config = Config(str(Path(__file__).parents[1] / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", f"sqlite+pysqlite:///{database_path}")

    command.upgrade(config, "head")

    with create_engine(f"sqlite+pysqlite:///{database_path}").connect() as connection:
        rows = connection.execute(text("SELECT name, used_runs FROM agent_run_budgets")).all()
    assert sorted(rows) == [("care-note-batch-public", 0), ("care-note-public", 0), ("season-allocation-public", 0)]


def test_downgrading_and_upgrading_keeps_used_batch_note_requests(tmp_path):
    database_path = tmp_path / "garden.db"
    config = Config(str(Path(__file__).parents[1] / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", f"sqlite+pysqlite:///{database_path}")
    engine = create_engine(f"sqlite+pysqlite:///{database_path}")
    command.upgrade(config, "head")
    with engine.begin() as connection:
        connection.execute(text("UPDATE agent_run_budgets SET used_runs = 40 WHERE name = 'care-note-batch-public'"))

    command.downgrade(config, "20261119_10")
    command.upgrade(config, "head")

    with engine.connect() as connection:
        used = connection.execute(text("SELECT used_runs FROM agent_run_budgets WHERE name = 'care-note-batch-public'")).scalar_one()
    assert used == 40


def test_downgrading_and_upgrading_keeps_used_care_note_requests(tmp_path):
    database_path = tmp_path / "garden.db"
    config = Config(str(Path(__file__).parents[1] / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", f"sqlite+pysqlite:///{database_path}")
    engine = create_engine(f"sqlite+pysqlite:///{database_path}")
    command.upgrade(config, "head")
    with engine.begin() as connection:
        connection.execute(text("UPDATE agent_run_budgets SET used_runs = 40 WHERE name = 'care-note-public'"))

    command.downgrade(config, "-1")
    command.upgrade(config, "head")

    with engine.connect() as connection:
        used = connection.execute(text("SELECT used_runs FROM agent_run_budgets WHERE name = 'care-note-public'")).scalar_one()
    assert used == 40


def test_every_table_has_row_level_security_on_postgresql(capsys):
    """Supabase's Data API could otherwise serve a table to anyone with the public key (ADR-0091)."""
    config = Config(str(Path(__file__).parents[1] / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", "postgresql+psycopg://garden@localhost/unused")

    command.upgrade(config, "20261223_12:head", sql=True)

    statements = capsys.readouterr().out
    protected = set(re.findall(r"ALTER TABLE (\w+) ENABLE ROW LEVEL SECURITY", statements))
    assert protected == set(Base.metadata.tables) | {"alembic_version"}
