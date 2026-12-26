
from getpass import getpass
from main import get_db_connection, hash_password

email = input("Enter your registered email: ").strip().lower()

new_password = getpass("Enter your new password: ")
confirm_password = getpass("Confirm your new password: ")

if len(new_password) < 8:
    print("Password must contain at least 8 characters.")
    raise SystemExit

if new_password != confirm_password:
    print("Passwords do not match.")
    raise SystemExit

connection = get_db_connection()

user = connection.execute(
    "SELECT id, email FROM users WHERE email = ?",
    (email,)
).fetchone()

if user is None:
    print("No account found with this email.")
else:
    password_hash = hash_password(new_password)

    connection.execute(
        "UPDATE users SET password_hash = ? WHERE email = ?",
        (password_hash, email)
    )

    connection.commit()
    print("Password reset successful!")

connection.close()
