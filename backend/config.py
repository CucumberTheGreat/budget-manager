import os


class Config:
    # Set DATABASE_URL as an environment variable, e.g.:
    # postgresql://username:password@localhost:5432/budget_planner
    SQLALCHEMY_DATABASE_URI = os.environ.get(
        "DATABASE_URL", "sqlite:///budget.db"
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
