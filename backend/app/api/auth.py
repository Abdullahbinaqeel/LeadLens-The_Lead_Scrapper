import secrets

from fastapi import APIRouter, Request, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from ..repositories.models import User
from ..services import auth_service as auth
from .deps import COOKIE, AdminUser, ApiError, Config, CurrentUser, Db
from .schemas import Login, NewUser, PasswordChange, Setup, UserPatch

router = APIRouter()


def user_out(u: User) -> dict:
    return {"user_id": u.user_id, "email": u.email, "role": u.role, "active": u.active, "created_at": u.created_at}


def _start(response: Response, db, settings, user: User) -> dict:
    token = auth.open_session(db, user)
    db.commit()
    response.set_cookie(COOKIE, token, httponly=True, samesite="lax", secure=settings.cookie_secure, path="/")
    return user_out(user)


@router.get("/auth/state")
def state(request: Request, db: Db, settings: Config) -> dict:
    """What the first screen needs: is an account set up, and is someone signed in?"""
    user = auth.session_user(db, settings, request.cookies.get(COOKIE))
    return {"needs_setup": not auth.has_users(db), "user": user_out(user) if user else None}


@router.post("/auth/setup", status_code=201)
def setup(body: Setup, response: Response, db: Db, settings: Config) -> dict:
    """Creates the first administrator. Closed for good once any account exists."""
    if auth.has_users(db):
        raise ApiError(409, "ALREADY_SET_UP", "An administrator already exists. Sign in instead.")
    user = auth.create_user(db, body.email, body.password, "admin")
    auth.audit(db, "setup", "ok", user.user_id)
    return _start(response, db, settings, user)


@router.post("/auth/login")
def login(body: Login, response: Response, db: Db, settings: Config) -> dict:
    user, locked = auth.login(db, settings, body.email, body.password)
    db.commit()
    if locked:
        raise ApiError(423, "LOCKED", f"Too many attempts. Try again in {settings.lockout_minutes} minutes.")
    if user is None:
        raise ApiError(401, "INVALID_CREDENTIALS", "The email or password is not correct.")
    return _start(response, db, settings, user)


@router.post("/auth/logout", status_code=204)
def logout(request: Request, response: Response, db: Db, user: CurrentUser) -> None:
    auth.close_session(db, request.cookies[COOKIE])
    db.commit()
    response.delete_cookie(COOKIE, path="/")


@router.post("/auth/password")
def change_password(body: PasswordChange, response: Response, db: Db, settings: Config, user: CurrentUser) -> dict:
    if not auth.verify(user.password_hash, body.current_password):
        raise ApiError(400, "WRONG_PASSWORD", "The current password is not correct.")
    user.password_hash = auth.hasher.hash(body.new_password)
    auth.close_all_sessions(db, user.user_id)
    auth.audit(db, "password_change", "ok", user.user_id)
    return _start(response, db, settings, user)


@router.get("/admin/users")
def list_users(db: Db, _: AdminUser) -> list[dict]:
    return [user_out(u) for u in db.scalars(select(User).order_by(User.created_at))]


@router.post("/admin/users", status_code=201)
def create_user(body: NewUser, db: Db, admin: AdminUser) -> dict:
    password = secrets.token_urlsafe(12)
    try:
        user = auth.create_user(db, body.email, password, body.role)
        auth.audit(db, "user_create", "ok", admin.user_id)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise ApiError(409, "EMAIL_TAKEN", "An account with this email already exists.") from None
    return {**user_out(user), "temporary_password": password}


@router.patch("/admin/users/{user_id}")
def update_user(user_id: str, body: UserPatch, db: Db, admin: AdminUser) -> dict:
    user = db.get(User, user_id)
    if user is None:
        raise ApiError(404, "NOT_FOUND", "This account does not exist.")
    loses_admin = user.role == "admin" and user.active and (body.active is False or body.role == "primary")
    if loses_admin:
        admins = db.scalar(select(func.count()).select_from(User).where(User.role == "admin", User.active.is_(True)))
        if admins <= 1:
            raise ApiError(409, "LAST_ADMIN", "At least one active administrator is needed.")
    if body.role:
        user.role = body.role
    if body.active is not None:
        user.active = body.active
        if not body.active:
            auth.close_all_sessions(db, user_id)
    auth.audit(db, "user_update", "ok", admin.user_id)
    db.commit()
    return user_out(user)
