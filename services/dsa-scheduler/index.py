"""Vercel entrypoint: the scheduler's FastAPI app, run from this folder.

Hosted settings (all set on the Vercel project, never committed):
DSA_API_KEY, DSA_DATABASE_URL and DSA_ALLOWED_HOSTS. See docs/HOSTING.md.
"""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))

from dsa_scheduler.api import app  # noqa: E402

__all__ = ["app"]
