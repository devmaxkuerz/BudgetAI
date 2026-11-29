from fastapi import APIRouter

router = APIRouter()

users = []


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
    user = {
        "email": email,
        "password": password,
        "role": "user"
    }

    users.append(user)

    return {
        "message": "Benutzer erstellt",
        "email": email
    }


@router.get("/users")
def get_users():
    return users