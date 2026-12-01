from auth.security import create_access_token

from fastapi import APIRouter
from sqlalchemy.orm import Session
import bcrypt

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
def register_user(
    email: str,
    password: str
):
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
def login_user(
    email: str,
    password: str
):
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