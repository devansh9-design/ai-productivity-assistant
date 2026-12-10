"""Pick the history backend for API tests.

Set DSA_TEST_DATABASE_URL to run them against Postgres (CI does); otherwise
each test uses its own SQLite file. One Postgres pool is shared by all tests.
"""
import os

from dsa_scheduler.history import PostgresHistory

URL = os.environ.get("DSA_TEST_DATABASE_URL", "")
_shared = None


def postgres():
    global _shared
    if _shared is None:
        _shared = PostgresHistory(URL)
    return _shared


def store(path):
    """create_app keyword arguments for a test's history."""
    return {"history": postgres()} if URL else {"db_path": path}
