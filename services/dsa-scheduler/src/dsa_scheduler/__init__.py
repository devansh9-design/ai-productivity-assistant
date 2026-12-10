"""DSA planning core. No database, calendar, or LLM side effects."""

from .engine import generate_plan

__all__ = ["generate_plan"]
