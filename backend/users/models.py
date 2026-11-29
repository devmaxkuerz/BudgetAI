from users.user_types import UserRole


class User:
    def __init__(
        self,
        email: str,
        password: str,
        role: UserRole = UserRole.USER
    ):
        self.email = email
        self.password = password
        self.role = role