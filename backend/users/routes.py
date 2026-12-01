from fastapi import APIRouter, Header
from sqlalchemy.orm import Session
import bcrypt

from auth.security import create_access_token, verify_token
from database.connection import SessionLocal
from database.models import User

router = APIRouter()


@router.get("/users/test")
def users_test():
    return {
        "module": "users",
        "status": "ok"
    }


@router.post("/users/register")
def register_user(email: str, password: str):
    db: Session = SessionLocal()

    hashed_password = bcrypt.hashpw(
        password.encode("utf-8"),
        bcrypt.gensalt()
    ).decode("utf-8")

    user = User(
        email=email,
        password=hashed_password,
        role="user"
    )

    db.add(user)
    db.commit()
    db.refresh(user)

    db.close()

    return {
        "message": "Benutzer erstellt",
        "id": user.id,
        "email": user.email
    }


@router.post("/users/login")
def login_user(email: str, password: str):
    db: Session = SessionLocal()

    user = db.query(User).filter(
        User.email == email
    ).first()

    if not user:
        db.close()
        return {
            "success": False,
            "message": "Benutzer nicht gefunden"
        }

    valid_password = bcrypt.checkpw(
        password.encode("utf-8"),
        user.password.encode("utf-8")
    )

    db.close()

    if not valid_password:
        return {
            "success": False,
            "message": "Falsches Passwort"
        }

    token = create_access_token(user.id)

    return {
        "access_token": token,
        "token_type": "bearer",
        "user_id": user.id,
        "email": user.email,
        "role": user.role
    }


@router.get("/users/me")
def get_current_user(
    authorization: str = Header(None)
):
    return {
        "authorization": authorization
    }


@router.get("/users")
def get_users():
    db: Session = SessionLocal()

    users = db.query(User).all()

    result = []

    for user in users:
        result.append({
            "id": user.id,
            "email": user.email,
            "role": user.role
        })

    db.close()

    return result