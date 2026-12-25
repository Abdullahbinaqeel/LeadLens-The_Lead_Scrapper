from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from ..config import Settings, get_settings
from ..db import get_db
from ..repositories.models import Lead, LeadRequest, User
from ..services import auth_service

COOKIE = "leadlens_session"


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status, self.code, self.message = status, code, message


Db = Annotated[Session, Depends(get_db)]
Config = Annotated[Settings, Depends(get_settings)]


def current_user(request: Request, db: Db, settings: Config) -> User:
    user = auth_service.session_user(db, settings, request.cookies.get(COOKIE))
    if user is None:
        raise ApiError(401, "NOT_SIGNED_IN", "Your session has ended. Sign in again.")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def admin_user(user: CurrentUser) -> User:
    if user.role != "admin":
        raise ApiError(403, "FORBIDDEN", "You do not have permission to manage users.")
    return user


AdminUser = Annotated[User, Depends(admin_user)]


def _check_owner(req: LeadRequest, user: User) -> None:
    if req.user_id != user.user_id and user.role != "admin":
        raise ApiError(403, "FORBIDDEN", "This search belongs to another user.")


def owned_request(request_id: str, db: Db, user: CurrentUser) -> LeadRequest:
    req = db.get(LeadRequest, request_id)
    if req is None:
        raise ApiError(404, "NOT_FOUND", "This search does not exist or was deleted.")
    _check_owner(req, user)
    return req


def owned_lead(lead_id: str, db: Db, user: CurrentUser) -> Lead:
    lead = db.get(Lead, lead_id)
    if lead is None:
        raise ApiError(404, "NOT_FOUND", "This lead does not exist or was deleted.")
    _check_owner(lead.request, user)
    return lead


OwnedRequest = Annotated[LeadRequest, Depends(owned_request)]
OwnedLead = Annotated[Lead, Depends(owned_lead)]
