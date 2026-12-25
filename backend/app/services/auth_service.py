"""Accounts and server-side sessions. Only a hash of the session token is stored."""
import hashlib
import re
import secrets
from datetime import timedelta

from argon2 import PasswordHasher
from argon2.exceptions import Argon2Error, InvalidHashError
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..config import Settings
from ..repositories.models import AuditLog, User, UserSession, utcnow

hasher = PasswordHasher()
# Checked when the email is unknown, so response time does not reveal which accounts exist.
_DUMMY = hasher.hash(secrets.token_hex(16))


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def clean_email(email: str) -> str:
    return email.strip().lower()


def is_email(email: str) -> bool:
    return len(email) <= 254 and re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) is not None


def verify(password_hash: str, password: str) -> bool:
    try:
        return hasher.verify(password_hash, password)
    except (Argon2Error, InvalidHashError):
        return False


def audit(db: Session, action: str, outcome: str, user_id: str | None = None) -> None:
    db.add(AuditLog(action=action, outcome=outcome, user_id=user_id))


def has_users(db: Session) -> bool:
    return bool(db.scalar(select(func.count()).select_from(User)))


def create_user(db: Session, email: str, password: str, role: str) -> User:
    user = User(email=clean_email(email), password_hash=hasher.hash(password), role=role)
    db.add(user)
    db.flush()
    return user


def login(db: Session, settings: Settings, email: str, password: str) -> tuple[User | None, bool]:
    """Returns (user, locked)."""
    user = db.scalar(select(User).where(User.email == clean_email(email)))
    now = utcnow()
    if user and user.locked_until and user.locked_until > now:
        audit(db, "login", "locked", user.user_id)
        return None, True
    ok = verify(user.password_hash if user else _DUMMY, password)
    if not user or not user.active or not ok:
        if user and not ok:
            user.failed_attempts += 1
            if user.failed_attempts >= settings.max_failed_logins:
                user.locked_until = now + timedelta(minutes=settings.lockout_minutes)
                user.failed_attempts = 0
        audit(db, "login", "denied", user.user_id if user else None)
        return None, False
    user.failed_attempts, user.locked_until = 0, None
    audit(db, "login", "ok", user.user_id)
    return user, False


def open_session(db: Session, user: User) -> str:
    token = secrets.token_urlsafe(32)
    db.add(UserSession(token_hash=_digest(token), user_id=user.user_id))
    return token


def session_user(db: Session, settings: Settings, token: str | None) -> User | None:
    if not token:
        return None
    s = db.get(UserSession, _digest(token))
    if s is None:
        return None
    now = utcnow()
    if now - s.last_seen > timedelta(minutes=settings.session_idle_minutes) or not s.user.active:
        db.delete(s)
        db.commit()
        return None
    if now - s.last_seen > timedelta(minutes=1):
        s.last_seen = now
        db.commit()
    return s.user


def close_session(db: Session, token: str) -> None:
    db.execute(delete(UserSession).where(UserSession.token_hash == _digest(token)))


def close_all_sessions(db: Session, user_id: str) -> None:
    db.execute(delete(UserSession).where(UserSession.user_id == user_id))
