import hashlib
import secrets
import jwt
from app.core.config import SECRET_KEY, ALGORITHM

# Membuat token identitas unik untuk setiap client
def generate_client_token(username: str):
    payload = {
        "sub": username,
        "type": "client",
        "jti": secrets.token_urlsafe(32)
    }

    token = jwt.encode(
        payload,
        SECRET_KEY,
        algorithm=ALGORITHM
    )

    return token

# Memvalidasi token dan memastikan username sesuai
def verify_client_token(client_token: str, username: str):
    try:
        payload = jwt.decode(
            client_token,
            SECRET_KEY,
            algorithms=[ALGORITHM]
        )

        if payload.get("type") != "client":
            return False

        if payload.get("sub") != username:
            return False

        if not payload.get("jti"):
            return False

        return True

    except jwt.InvalidTokenError:
        return False

# Mengubah token menjadi hash SHA-256 untuk identitas client
def hash_client_token(client_token: str):
    token_bytes = client_token.encode("utf-8")
    token_hash = hashlib.sha256(token_bytes).hexdigest()

    return token_hash