from pydantic import BaseModel, Field, field_validator
from typing import Literal, Optional
from datetime import datetime
import uuid


class ExperimentCreate(BaseModel):
    scheduled_date: Optional[datetime] = None


class ExperimentPlanCreate(BaseModel):
    confidence_level: str
    plan_description: str
    scheduled_date: Optional[datetime] = None


class ExperimentBeforeState(BaseModel):
    plan_description: str
    prediction: str
    how_will_i_know: Optional[str] = None
    bip_before: float
    distress_thermometer_expected: float
    tempting_behaviors: Optional[str] = None
    confidence_level: str
    times_per_day: Optional[int] = None
    scheduled_time_bucket: Optional[str] = None
    # Set when the child picks the day themselves — an exposure set up in session with the day left
    # for them. Left out, the day already on the exposure stands.
    scheduled_date: Optional[datetime] = None


class ExperimentSessionSetup(BaseModel):
    """An exposure set up with the child in session: the child answers, the clinician types.

    Peter, 2026-09-10 — the answers are still the child's. The day is optional: left empty, the
    child picks it at home and the step waits on their ladder until they do. `scheduled_dates` is
    several days, each its own exposure, all at `scheduled_time_bucket` (Peter, 2026-11-28).
    """
    prediction: str = Field(min_length=1)
    how_will_i_know: Optional[str] = None
    bip_before: float = Field(ge=0, le=100)
    distress_thermometer_expected: float = Field(ge=1, le=10)
    # The safety and avoidance behaviors or rituals the child might want to do, as the child app
    # stores them: {"safety": [...]}. lib/temptingBehaviors.ts
    tempting_behaviors: Optional[str] = None
    confidence_level: Literal['low', 'medium', 'high']
    scheduled_date: Optional[datetime] = None
    scheduled_dates: Optional[list[datetime]] = Field(default=None, max_length=31)
    scheduled_time_bucket: Optional[Literal['morning', 'afternoon', 'evening']] = None


class ExposureScheduleItem(BaseModel):
    """One rung's days. No days: no day, for the child to pick at home. No time of day: any time."""
    avoidance_behavior_id: uuid.UUID
    scheduled_dates: list[datetime] = Field(default_factory=list, max_length=31)
    scheduled_time_bucket: Optional[Literal['morning', 'afternoon', 'evening']] = None


class ExposureSchedule(BaseModel):
    """Every exposure on an action plan scheduled at once (Peter, 2026-12-03).
    docs/plans/action-plan-scheduling.md"""
    items: list[ExposureScheduleItem] = Field(min_length=1, max_length=50)
    # The plan's days, as instants: the start of its first day and the end of its last, in the
    # clinician's time. Only exposures with no day or a day in here are changed.
    starts_at: datetime
    ends_at: datetime

    @field_validator("items")
    @classmethod
    def each_rung_once(cls, items: list[ExposureScheduleItem]) -> list[ExposureScheduleItem]:
        if len({i.avoidance_behavior_id for i in items}) != len(items):
            raise ValueError("Each rung once")
        return items


class ExperimentAfterState(BaseModel):
    feared_outcome_occurred: bool
    what_happened: str
    was_surprised: Optional[bool] = None
    distress_thermometer_actual: float
    bip_after: float
    what_learned: str
    # When it happened, for the teen data testing page only. Refused unless TEEN_DATA_TESTING is
    # on (app/core/teen_testing.py). Left out, it is now.
    completed_at: Optional[datetime] = None


class ExperimentResponse(BaseModel):
    id: uuid.UUID
    ladder_rung_id: Optional[uuid.UUID] = None
    avoidance_behavior_id: Optional[uuid.UUID] = None
    patient_id: uuid.UUID
    status: str
    scheduled_date: Optional[datetime] = None
    completed_date: Optional[datetime] = None
    # Before state
    plan_description: Optional[str] = None
    prediction: Optional[str] = None
    how_will_i_know: Optional[str] = None
    bip_before: Optional[float] = None
    distress_thermometer_expected: Optional[float] = None
    tempting_behaviors: Optional[str] = None
    confidence_level: Optional[str] = None
    times_per_day: Optional[int] = None
    scheduled_time_bucket: Optional[str] = None
    # After state
    feared_outcome_occurred: Optional[bool] = None
    what_happened: Optional[str] = None
    was_surprised: Optional[bool] = None
    distress_thermometer_actual: Optional[float] = None
    bip_after: Optional[float] = None
    what_learned: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class ExperimentListResponse(BaseModel):
    id: uuid.UUID
    ladder_rung_id: Optional[uuid.UUID] = None
    avoidance_behavior_id: Optional[uuid.UUID] = None
    status: str
    scheduled_date: Optional[datetime] = None
    scheduled_time_bucket: Optional[str] = None
    completed_date: Optional[datetime] = None
    # The child found it too hard: when, and their reason if they gave one.
    too_hard_at: Optional[datetime] = None
    too_hard_reason: Optional[str] = None
    plan_description: Optional[str] = None
    confidence_level: Optional[str] = None
    bip_before: Optional[float] = None
    bip_after: Optional[float] = None
    distress_thermometer_expected: Optional[float] = None
    distress_thermometer_actual: Optional[float] = None
    feared_outcome_occurred: Optional[bool] = None
    what_learned: Optional[str] = None
    prediction: Optional[str] = None
    how_will_i_know: Optional[str] = None
    tempting_behaviors: Optional[str] = None
    what_happened: Optional[str] = None
    was_surprised: Optional[bool] = None
    behavior_name: Optional[str] = None
    situation_name: Optional[str] = None
    trigger_situation_id: Optional[uuid.UUID] = None
    created_at: datetime

    class Config:
        from_attributes = True
