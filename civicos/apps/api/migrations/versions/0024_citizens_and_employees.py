"""0024_citizens_and_employees.sql

Revision ID: 0024
Revises: 0023
"""
from migrations.sqlfile import run

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    run("0024_citizens_and_employees.sql")


def downgrade() -> None:
    raise NotImplementedError("SQL migrations are forward-only; restore from a backup to go back.")
