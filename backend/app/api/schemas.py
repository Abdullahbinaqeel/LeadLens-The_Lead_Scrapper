import re
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator

from ..services.auth_service import clean_email, is_email
from ..services.normalization import collapse, split_location

# These become a file name and a search query in the scraper, so path and shell characters are refused.
_FORBIDDEN = re.compile(r'[\\/:*?"<>|{}\[\]`$%^~;=]|\.\.')


def _search_text(v: str) -> str:
    v = collapse(v)
    if _FORBIDDEN.search(v):
        raise ValueError("Use letters, numbers, spaces and simple punctuation only.")
    return v


SearchText = Annotated[str, AfterValidator(_search_text)]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(Body):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)


def _email(v: str) -> str:
    v = clean_email(v)
    if not is_email(v):
        raise ValueError("Enter a valid email address.")
    return v


Email = Annotated[str, AfterValidator(_email)]
NewPassword = Annotated[str, Field(min_length=10, max_length=200)]


class Setup(Body):
    email: Email
    password: NewPassword


class PasswordChange(Body):
    current_password: str = Field(max_length=200)
    new_password: NewPassword


class NewUser(Body):
    email: Email
    role: Literal["primary", "admin"] = "primary"


class UserPatch(Body):
    active: bool | None = None
    role: Literal["primary", "admin"] | None = None


class NewLeadRequest(Body):
    category: SearchText = Field(max_length=120)
    location: SearchText = Field(max_length=200)
    keywords: SearchText | None = Field(None, max_length=120)
    lead_count: int = Field(20, ge=1, le=50)

    @field_validator("category")
    @classmethod
    def _category(cls, v: str) -> str:
        if len(v) < 2:
            raise ValueError("Enter a business category, for example gyms.")
        return v

    @field_validator("location")
    @classmethod
    def _location(cls, v: str) -> str:
        city, state, _ = split_location(v)
        if not city or not state:
            raise ValueError("Enter a city and a state or country, for example Houston, Texas.")
        return v


class DraftPatch(Body):
    text: str = Field(min_length=1, max_length=1200)
    updated_at: str
