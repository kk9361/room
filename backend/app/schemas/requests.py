import re
from datetime import date
from typing import Annotated, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Identifier = Annotated[str, StringConstraints(min_length=1, max_length=64)]
Money = Annotated[int, Field(strict=True, gt=0, le=10_000_000_000)]
Password = Annotated[str, StringConstraints(min_length=6, max_length=128)]


class RequestModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(RequestModel):
    identifier: Text
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]
    device_label: str = Field(default="Web", max_length=100)
    client: Literal["web", "mobile"] = "web"


class Register(RequestModel):
    username: Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_]{3,40}$")] | None = None
    email: str = Field(max_length=254)
    display_name: Text
    password: Password

    @field_validator("email")
    @classmethod
    def email_valid(cls, value):
        value = value.strip().lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Enter a valid email address")
        return value


class PasswordRecoveryRequest(RequestModel):
    email: str = Field(max_length=254)

    @field_validator("email")
    @classmethod
    def email_valid(cls, value):
        value = value.strip().lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Enter a valid email address")
        return value


class PasswordRecoveryComplete(RequestModel):
    token: Annotated[str, StringConstraints(min_length=20, max_length=200)]
    new_password: Password


class Refresh(RequestModel):
    refresh_token: str | None = Field(default=None, max_length=200)
    client: Literal["web", "mobile"] = "web"


class PasswordChange(RequestModel):
    current_password: Annotated[str, StringConstraints(max_length=128)]
    new_password: Password
    client: Literal["web", "mobile"] = "web"


class Profile(RequestModel):
    display_name: Text


class AvatarUpdate(RequestModel):
    avatar_data: Annotated[str, StringConstraints(min_length=30, max_length=48_000)] | None

    @field_validator("avatar_data")
    @classmethod
    def avatar_is_small_jpeg(cls, value):
        if value is not None and not re.fullmatch(r"data:image/jpeg;base64,[A-Za-z0-9+/]+=*", value):
            raise ValueError("Profile photos must be JPEG images under 36 KB")
        return value


class ChatMessageCreate(RequestModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class RoomCreate(RequestModel):
    name: Text
    timezone: str = "Asia/Kolkata"

    @field_validator("timezone")
    @classmethod
    def timezone_valid(cls, value):
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError:
            raise ValueError("Unknown timezone")
        return value


class RoomPatch(RequestModel):
    name: Text | None = None
    status: Literal["active", "archived"] | None = None
    allow_member_expenses: bool | None = None
    timezone: str | None = None

    @field_validator("timezone")
    @classmethod
    def timezone_valid(cls, value):
        return RoomCreate.timezone_valid(value) if value else value


class Invitation(RequestModel):
    email_or_username: Text
    expires_in_days: int = Field(default=7, ge=1, le=30)
    role: Literal["room_admin", "room_member"] = "room_member"


class AcceptInvitation(RequestModel):
    token: Annotated[str, StringConstraints(min_length=20, max_length=200)]


class MemberPatch(RequestModel):
    role: Literal["room_admin", "room_member"] | None = None
    status: Literal["active", "removed", "left"] | None = None


class Category(RequestModel):
    name: Text
    icon: str = Field(default="tag", max_length=40)


class CategoryPatch(RequestModel):
    name: Text | None = None
    is_active: bool | None = None


class Share(RequestModel):
    user_id: Identifier
    share_paise: int = Field(strict=True, ge=0, le=10_000_000_000)


class Percentage(RequestModel):
    user_id: Identifier
    basis_points: int = Field(strict=True, ge=0, le=10000)


class Expense(RequestModel):
    expense_date: date
    description: Text
    category_id: Identifier | None = None
    paid_by: Identifier
    total_paise: Money
    split_type: Literal["equal", "exact", "percentage"] = "equal"
    participants: list[Identifier] = Field(min_length=1, max_length=100)
    shares: list[Share] | None = Field(default=None, max_length=100)
    percentages: list[Percentage] | None = Field(default=None, max_length=100)


class Reverse(RequestModel):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]


class PersonalExpense(RequestModel):
    expense_date: date
    description: Text
    category_id: Identifier | None = None
    amount_paise: Money
    notes: str = Field(default="", max_length=2000)
    payment_method: Literal["cash", "upi", "debit_card", "credit_card", "bank", "other"] = "other"


class PersonalPatch(RequestModel):
    expense_date: date | None = None
    description: Text | None = None
    category_id: Identifier | None = None
    amount_paise: Money | None = None
    notes: str | None = Field(default=None, max_length=2000)
    payment_method: Literal["cash", "upi", "debit_card", "credit_card", "bank", "other"] | None = None


class CategoryLimit(RequestModel):
    category_id: Identifier
    limit_paise: Money


class BudgetPlan(RequestModel):
    limit_paise: Money
    category_limits: list[CategoryLimit] = Field(default_factory=list, max_length=100)


class SavingsGoal(RequestModel):
    name: Text
    target_paise: Money
    saved_paise: int = Field(default=0, strict=True, ge=0, le=10_000_000_000)


class Settlement(RequestModel):
    from_user_id: Identifier
    to_user_id: Identifier
    amount_paise: Money
    payment_method: Literal["upi", "cash", "bank", "other"] = "upi"
    note: str = Field(default="", max_length=500)
    payment_request_id: Identifier | None = None
    payment_attempt_id: Identifier | None = None
    utr: Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[A-Za-z0-9]{6,40}$")] | None = (
        None
    )


class UpiProfile(RequestModel):
    upi_id: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, to_lower=True, pattern=r"^[a-zA-Z0-9._-]{2,100}@[a-zA-Z0-9.-]{2,64}$"
        ),
    ]
    account_name: Text
    confirmation: Literal["I CONFIRM THIS IS MY UPI ID"]


class PaymentAttemptCreate(RequestModel):
    to_user_id: Identifier
    amount_paise: Money
    payment_request_id: Identifier | None = None


class ReversalDecision(RequestModel):
    reversal_id: Identifier


class PaymentRequestCreate(RequestModel):
    payer_id: Identifier
    amount_paise: Money
    message: str = Field(default="", max_length=500)


class Announcement(RequestModel):
    title: Text
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]


class AnnouncementPatch(RequestModel):
    title: Text | None = None
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)] | None = (
        None
    )
    status: Literal["published", "archived"] | None = None


class AnnouncementRead(RequestModel):
    announcement_ids: list[Identifier] = Field(min_length=1, max_length=100)


class AccountStatus(RequestModel):
    status: Literal["active", "disabled"]


class ClearApplicationData(RequestModel):
    confirmation: Literal["CLEAR ALL DATA"]
    current_password: Annotated[str, StringConstraints(min_length=1, max_length=128)]
