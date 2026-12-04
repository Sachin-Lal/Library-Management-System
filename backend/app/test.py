from security import hash_password

hash = hash_password("admin123")
print(f"Hashed password: {hash}")