"""Strict, bounded HTTP contracts. The pure core has no Pydantic dependency."""

from datetime import date
from typing import Annotated, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

Text = Annotated[str, StringConstraints(min_length=1, max_length=250, pattern=r"\S")]
DateText = Annotated[str, StringConstraints(pattern=r"^\d{4}-\d{2}-\d{2}$")]
Minutes = Annotated[int, Field(ge=1, le=1440)]
Ids = Annotated[list[Text], Field(max_length=1000)]
Concepts = Annotated[list[Text], Field(max_length=100)]
SheetId = Literal["striver-a2z", "love-babbar-450", "competitive-programming-roadmap"]


class Contract(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")


class DailyBudget(Contract):
    date: DateText
    minutes: Annotated[int, Field(ge=0, le=1440)]


class PlanningInputs(Contract):
    schema_version: Literal["1"] = "1"
    timezone: Text
    start_date: DateText
    deadline: DateText
    seed: Annotated[int, Field(ge=0, le=2**63 - 1)] = 0
    revision_percent: Annotated[int, Field(ge=0, le=50)] = 20
    completed_problem_ids: Ids = Field(default_factory=list)
    daily_budgets: Annotated[list[DailyBudget], Field(max_length=366)]

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as error:
            raise ValueError("timezone must be an available IANA timezone") from error
        return value

    @model_validator(mode="after")
    def valid_window(self):
        start, end = date.fromisoformat(self.start_date), date.fromisoformat(self.deadline)
        if not 0 <= (end - start).days <= 365:
            raise ValueError("planning window must be between 1 and 366 inclusive days")
        days = [day.date for day in self.daily_budgets]
        if len(set(days)) != len(days):
            raise ValueError("daily budget dates must be unique")
        if any(not start <= date.fromisoformat(day) <= end for day in days):
            raise ValueError("budget date is outside the planning window")
        if len(set(self.completed_problem_ids)) != len(self.completed_problem_ids):
            raise ValueError("completed_problem_ids must be unique")
        return self


class Problem(Contract):
    id: Text
    title: Text
    estimated_minutes: Minutes
    concepts: Concepts
    prerequisite_ids: Annotated[list[Text], Field(max_length=100)] = Field(default_factory=list)


class PlanRequest(PlanningInputs):
    dataset_version: Text
    sheet_id: Text
    mode: Literal["sheet", "concept_coverage"]
    target_concepts: Concepts = Field(default_factory=list)
    sheet_problem_ids: Ids = Field(default_factory=list)
    problems: Annotated[list[Problem], Field(min_length=1, max_length=1000)]


class LeetCodeRequest(PlanningInputs):
    sheet_id: Literal["custom-leetcode-starter"] = "custom-leetcode-starter"
    mode: Literal["concept_coverage"] = "concept_coverage"
    include_paid: bool = False
    target_concepts: Annotated[list[Text], Field(min_length=1, max_length=100)]


class SheetRequest(PlanningInputs):
    sheet_id: SheetId
    estimates: Annotated[dict[Text, Minutes], Field(max_length=1000)]
    selected_entry_ids: Annotated[list[Text], Field(min_length=1, max_length=1000)] | None = None
    include_paid: bool = False
    include_unknown_access: bool = False


class Assignment(Contract):
    problem_id: Text
    title: Text
    estimated_minutes: Minutes


class PlanDay(Contract):
    date: DateText
    budget_minutes: int
    revision_reserved_minutes: int
    study_minutes: int
    assignments: list[Assignment]


class SheetScope(Contract):
    scope: Literal["explicit_subset", "unique_practice_problems"]
    total_source_entries: int
    selected_source_entries: int
    learning_and_contests_scheduled: Literal[False]
    repeated_problem_policy: str
    skipped_not_found: list[Text] = Field(default_factory=list)


class PlanResponse(Contract):
    schema_version: Literal["1"]
    algorithm_version: Text
    dataset_version: Text
    sheet_id: Text
    seed: int
    timezone: Text
    feasible: bool
    days: list[PlanDay]
    uncovered_concepts: list[str]
    unscheduled_problem_ids: list[str]
    assumptions: list[str]
    alternatives: list[str]
    source_sheet_scope: SheetScope | None = None


class SheetSummary(Contract):
    sheet_id: SheetId
    version: Text
    entry_count: int
    unique_problem_count: int


class HealthResponse(Contract):
    status: Literal["ok"] = "ok"
    planning_configured: bool
    storage: Literal["sqlite", "postgres"]


UUIDText = Annotated[str, StringConstraints(pattern=r"^[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$")]


class AttemptRequest(Contract):
    attempt_id: UUIDText
    goal_id: UUIDText
    problem_id: Text
    attempt_date: DateText
    timezone: Text = "Asia/Kolkata"
    outcome: Literal["solved", "failed", "skipped"]
    minutes: Annotated[int, Field(ge=0, le=1440)]
    estimated_minutes: Minutes
    used_hint: bool = False
    used_editorial: bool = False
    session_id: UUIDText | None = None

    @field_validator("attempt_id", "goal_id", "session_id")
    @classmethod
    def canonical_uuid(cls, value):
        return str(UUID(value)) if value is not None else None

    @model_validator(mode="after")
    def validate_attempt(self):
        date.fromisoformat(self.attempt_date)
        try:
            ZoneInfo(self.timezone)
        except (ZoneInfoNotFoundError, ValueError) as error:
            raise ValueError("timezone must be an available IANA timezone") from error
        if self.outcome != "skipped" and self.minutes == 0:
            raise ValueError("solved and failed attempts need positive time spent")
        return self


class StudyRequest(PlanningInputs):
    goal_id: UUIDText
    focus: Literal["interviews", "competitive_programming", "fundamentals"] = "interviews"
    level: Literal["beginner", "intermediate", "advanced"] = "beginner"
    sheet_id: SheetId | Literal["custom-leetcode-starter"] | None = None
    target_concepts: Concepts = Field(default_factory=list)
    selected_entry_ids: Annotated[list[Text], Field(min_length=1, max_length=1000)] | None = None
    default_estimated_minutes: Minutes = 45
    include_paid: bool = False
    include_unknown_access: bool = False

    @field_validator("goal_id")
    @classmethod
    def canonical_goal_uuid(cls, value):
        return str(UUID(value))


class RecommendationRequest(Contract):
    focus: Literal["interviews", "competitive_programming", "fundamentals"]
    level: Literal["beginner", "intermediate", "advanced"]
    daily_minutes: Annotated[int, Field(ge=1, le=1440)]
    days: Annotated[int, Field(ge=1, le=366)]


class RecommendationResponse(Contract):
    sheet_id: SheetId | Literal["custom-leetcode-starter"]
    reason: Text
    automatic_substitution: Literal[False]
    note: str


class ProgressResponse(Contract):
    attempt_count: int
    unique_solved: int
    independently_solved: int
    solved_problem_ids: list[str]


class StudySession(Assignment):
    date: DateText
    kind: Literal["practice", "revision", "retry"]
    session_id: UUIDText
    locked: bool
    due_date: DateText | None = None
    goal_id: UUIDText | None = None
    baseline_estimated_minutes: Minutes | None = None
    moved_from_session_id: UUIDText | None = None


class Review(Assignment):
    due_date: DateText
    kind: Literal["revision", "retry"]


class DailyTotal(Contract):
    date: DateText
    budget_minutes: int
    assigned_minutes: int
    revision_reserved_minutes: int


class BudgetConflict(Contract):
    date: DateText
    locked_minutes: int
    budget_minutes: int


class AdaptiveResponse(Contract):
    algorithm_version: Literal["adaptive-v1"]
    base_plan: PlanResponse
    sessions: list[StudySession]
    daily_totals: list[DailyTotal]
    duration_factor: float
    calibration_samples: int
    progress: ProgressResponse
    pending_reviews: list[Review]
    locked_budget_conflicts: list[BudgetConflict]
    feasible: bool
    policy: str
    source_sheet_scope: SheetScope | None = None


class ProposalResponse(Contract):
    proposal_id: UUIDText
    goal_id: UUIDText
    base_version: int
    history_order: int
    plan: AdaptiveResponse
    confirmed: bool = False


class SessionChangeRequest(Contract):
    """An explicit cancel or move of one confirmed session. Previewed first, then confirmed."""
    goal_id: UUIDText
    action: Literal["cancel", "move"]
    new_date: DateText | None = None
    timezone: Text

    @field_validator("goal_id")
    @classmethod
    def canonical_goal_uuid(cls, value):
        return str(UUID(value))

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as error:
            raise ValueError("timezone must be an available IANA timezone") from error
        return value

    @model_validator(mode="after")
    def date_matches_action(self):
        if (self.action == "move") != (self.new_date is not None):
            raise ValueError("new_date is required to move a session and not allowed to cancel one")
        if self.new_date is not None:
            date.fromisoformat(self.new_date)
        return self


class ChangeConfirmRequest(Contract):
    session_id: UUIDText
    timezone: Text

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as error:
            raise ValueError("timezone must be an available IANA timezone") from error
        return value
