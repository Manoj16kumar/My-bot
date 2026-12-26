
from fastapi import (
    FastAPI, UploadFile, File, Form,
    Depends, HTTPException, status
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, Field
from dotenv import load_dotenv
from tavily import TavilyClient

import ollama
import os
import tempfile
import csv
import io
import re
import sqlite3
import hashlib
import secrets
import hmac
import jwt

from datetime import datetime, timedelta, timezone

from google.oauth2 import id_token
from google.auth.transport import requests as google_requests

from pypdf import PdfReader
from docx import Document
from openpyxl import load_workbook


# --------------------------------------------------
# CONFIGURATION
# --------------------------------------------------

load_dotenv()

app = FastAPI(title="My AI Chatbot API")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATABASE_PATH = os.path.join(BASE_DIR, "users.db")

JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY")
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID")
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_HOURS = 24

if not JWT_SECRET_KEY:
    raise RuntimeError(
        "JWT_SECRET_KEY is missing. Please add it to your .env file."
    )

tavily_api_key = os.getenv("TAVILY_API_KEY")

tavily_client = (
    TavilyClient(api_key=tavily_api_key)
    if tavily_api_key else None
)

security = HTTPBearer(auto_error=False)


# --------------------------------------------------
# CORS
# --------------------------------------------------

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------
# DATABASE
# --------------------------------------------------

def get_db_connection():
    connection = sqlite3.connect(DATABASE_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def initialize_database():
    connection = get_db_connection()

    connection.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            created_at TEXT NOT NULL,
            google_sub TEXT UNIQUE
        )
    """)

    # Safely add the Google account identifier to existing databases.
    existing_columns = {
        row["name"] for row in connection.execute("PRAGMA table_info(users)").fetchall()
    }
    if "google_sub" not in existing_columns:
        connection.execute("ALTER TABLE users ADD COLUMN google_sub TEXT")
    connection.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub)")

    connection.commit()
    connection.close()


initialize_database()


# --------------------------------------------------
# REQUEST MODELS
# --------------------------------------------------

class RegisterRequest(BaseModel):
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=1, max_length=128)


class GoogleLoginRequest(BaseModel):
    credential: str = Field(min_length=20)


class ChatRequest(BaseModel):
    message: str


# --------------------------------------------------
# PASSWORD SECURITY
# --------------------------------------------------

def hash_password(password: str):
    salt = secrets.token_bytes(16)

    password_hash = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1
    )

    return f"{salt.hex()}:{password_hash.hex()}"


def verify_password(password: str, stored_hash: str):
    try:
        salt_hex, hash_hex = stored_hash.split(":")

        salt = bytes.fromhex(salt_hex)
        original_hash = bytes.fromhex(hash_hex)

        new_hash = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=2**14,
            r=8,
            p=1
        )

        return hmac.compare_digest(
            new_hash,
            original_hash
        )

    except (ValueError, TypeError):
        return False


# --------------------------------------------------
# JWT TOKEN
# --------------------------------------------------

def create_access_token(user_id: int, email: str):
    expiration = (
        datetime.now(timezone.utc)
        + timedelta(hours=ACCESS_TOKEN_EXPIRE_HOURS)
    )

    payload = {
        "sub": str(user_id),
        "email": email,
        "exp": expiration
    }

    return jwt.encode(
        payload,
        JWT_SECRET_KEY,
        algorithm=JWT_ALGORITHM
    )


# --------------------------------------------------
# AUTHENTICATION DEPENDENCY
# --------------------------------------------------

def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security)
):
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Please log in to continue.",
            headers={"WWW-Authenticate": "Bearer"}
        )

    token = credentials.credentials

    try:
        payload = jwt.decode(
            token,
            JWT_SECRET_KEY,
            algorithms=[JWT_ALGORITHM]
        )

        user_id = payload.get("sub")

        if not user_id:
            raise HTTPException(
                status_code=401,
                detail="Invalid authentication token."
            )

    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=401,
            detail="Your session has expired. Please log in again."
        )

    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=401,
            detail="Invalid authentication token."
        )

    connection = get_db_connection()

    user = connection.execute(
        "SELECT id, email FROM users WHERE id = ?",
        (user_id,)
    ).fetchone()

    connection.close()

    if user is None:
        raise HTTPException(
            status_code=401,
            detail="User account not found."
        )

    return {
        "id": user["id"],
        "email": user["email"]
    }


# --------------------------------------------------
# HOME
# --------------------------------------------------

@app.get("/")
def home():
    return {
        "message": "AI Chatbot Backend is running"
    }


# --------------------------------------------------
# REGISTER
# --------------------------------------------------

@app.post("/auth/register")
def register(request: RegisterRequest):

    email = request.email.strip().lower()
    password = request.password

    if not re.fullmatch(
        r"[^@\s]+@[^@\s]+\.[^@\s]+",
        email
    ):
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid email address."
        )

    password_hash = hash_password(password)

    connection = get_db_connection()

    try:
        connection.execute(
            """
            INSERT INTO users (email, password_hash, created_at)
            VALUES (?, ?, ?)
            """,
            (
                email,
                password_hash,
                datetime.now(timezone.utc).isoformat()
            )
        )

        connection.commit()

        return {
            "message": "Registration successful. Please log in.",
            "email": email
        }

    except sqlite3.IntegrityError:
        raise HTTPException(
            status_code=409,
            detail="This email is already registered."
        )

    finally:
        connection.close()


# --------------------------------------------------
# LOGIN
# --------------------------------------------------

@app.post("/auth/login")
def login(request: LoginRequest):

    email = request.email.strip().lower()

    connection = get_db_connection()

    user = connection.execute(
        """
        SELECT id, email, password_hash
        FROM users
        WHERE email = ?
        """,
        (email,)
    ).fetchone()

    connection.close()

    if user is None or not verify_password(
        request.password,
        user["password_hash"] if user else ""
    ):
        raise HTTPException(
            status_code=401,
            detail="Wrong credentials. Please check and try again."
        )

    access_token = create_access_token(
        user["id"],
        user["email"]
    )

    return {
        "message": "Login successful.",
        "access_token": access_token,
        "token_type": "bearer",
        "user": {
            "id": user["id"],
            "email": user["email"]
        }
    }


# --------------------------------------------------
# CURRENT LOGGED-IN USER
# --------------------------------------------------

@app.get("/auth/me")
def get_me(user: dict = Depends(get_current_user)):
    return {
        "message": "Authenticated successfully.",
        "user": user
    }


# --------------------------------------------------
# GOOGLE SIGN-IN
# --------------------------------------------------

@app.post("/auth/google")
def google_login(request: GoogleLoginRequest):
    if not GOOGLE_CLIENT_ID:
        raise HTTPException(
            status_code=503,
            detail="Google sign-in is not configured on the backend."
        )

    try:
        google_user = id_token.verify_oauth2_token(
            request.credential,
            google_requests.Request(),
            GOOGLE_CLIENT_ID
        )

    except ValueError as exc:
        print("Google token verification failed:", repr(exc))

        raise HTTPException(
            status_code=401,
            detail="Google credential is invalid or expired. Please try again."
        )

    google_sub = google_user.get("sub")
    email = (google_user.get("email") or "").strip().lower()
    email_verified = google_user.get("email_verified") is True
    hosted_domain = google_user.get("hd")

    if not google_sub or not email or not email_verified:
        raise HTTPException(
            status_code=401,
            detail="Google must provide a verified email address."
        )

    # Google is authoritative for Gmail and verified Google Workspace addresses.
    if not (email.endswith("@gmail.com") or hosted_domain):
        raise HTTPException(
            status_code=403,
            detail="Please use a Gmail or Google Workspace account for Google sign-in."
        )

    connection = get_db_connection()
    try:
        user = connection.execute(
            "SELECT id, email, google_sub FROM users WHERE google_sub = ?",
            (google_sub,)
        ).fetchone()

        if user is None:
            # Link an existing password account only when Google has verified
            # an authoritative Gmail / Workspace address for that same email.
            user = connection.execute(
                "SELECT id, email, google_sub FROM users WHERE email = ?",
                (email,)
            ).fetchone()

            if user is not None:
                if user["google_sub"] and user["google_sub"] != google_sub:
                    raise HTTPException(
                        status_code=409,
                        detail="This email is already linked to a different Google account."
                    )
                connection.execute(
                    "UPDATE users SET google_sub = ? WHERE id = ?",
                    (google_sub, user["id"])
                )
                connection.commit()
            else:
                cursor = connection.execute(
                    """
                    INSERT INTO users (email, password_hash, created_at, google_sub)
                    VALUES (?, ?, ?, ?)
                    """,
                    (email, "", datetime.now(timezone.utc).isoformat(), google_sub)
                )
                connection.commit()
                user = {"id": cursor.lastrowid, "email": email}

        user_id = user["id"]
        user_email = user["email"]
    finally:
        connection.close()

    access_token = create_access_token(user_id, user_email)
    return {
        "message": "Google sign-in successful.",
        "access_token": access_token,
        "token_type": "bearer",
        "user": {"id": user_id, "email": user_email}
    }


# --------------------------------------------------
# WEB SEARCH DETECTION
# --------------------------------------------------

def needs_web_search(message: str):

    message = message.lower().strip()

    # Greetings and simple conversations
    simple_messages = [
        "hi", "hello", "hey", "hai",
        "good morning", "good afternoon",
        "good evening", "how are you",
        "who are you", "thank you",
        "thanks", "bye"
    ]

    if message in simple_messages:
        return False

    # Search only when current or online information is needed
    search_keywords = [
        "latest",
        "today",
        "current",
        "currently",
        "recent",
        "news",
        "weather",
        "stock price",
        "share price",
        "live score",
        "2026",
        "this week",
        "this month",
        "right now"
    ]

    return any(keyword in message for keyword in search_keywords)


# --------------------------------------------------
# OLLAMA LLM
# --------------------------------------------------


def ask_llm(prompt, system_prompt=None):

    messages = []

    if system_prompt:
        messages.append({
            "role": "system",
            "content": system_prompt
        })

    messages.append({
        "role": "user",
        "content": prompt
    })

    response = ollama.chat(
        model="llama3.2:3b",
        messages=messages,
        keep_alive="10m",
        options={
            "num_predict": 250,
            "temperature": 0.4
        }
    )

    return response["message"]["content"]



# --------------------------------------------------
# TEXT CHAT - AUTHENTICATED
# --------------------------------------------------

@app.post("/chat")
def chat(
    request: ChatRequest,
    user: dict = Depends(get_current_user)
):

    user_message = request.message.strip()

    if not user_message:
        return {
            "bot_response": "Please enter a message.",
            "sources": []
        }

    search_context = ""
    sources = []

    if needs_web_search(user_message) and tavily_client:

        try:
            results = tavily_client.search(
                query=user_message,
                search_depth="basic",
                max_results=3
            )

            for result in results.get("results", []):

                search_context += (
                    f"\nTitle: {result.get('title', '')}"
                    f"\nContent: {result.get('content', '')}"
                    f"\nURL: {result.get('url', '')}\n"
                )

                sources.append({
                    "title": result.get("title", ""),
                    "url": result.get("url", "")
                })

        except Exception as e:
            print("Tavily Error:", e)

    if search_context:

        system_prompt = (
            "You are a helpful assistant. "
            "Use the web results to answer. "
            "Do not invent facts.\n"
            + search_context
        )

    else:

        system_prompt = (
            "You are a helpful AI assistant. "
            "Answer naturally and clearly."
        )

    answer = ask_llm(
        user_message,
        system_prompt
    )

    return {
        "user_message": user_message,
        "bot_response": answer,
        "sources": sources,
        "user": user["email"]
    }


# --------------------------------------------------
# IMAGE ANALYSIS - AUTHENTICATED
# --------------------------------------------------

@app.post("/image")
async def analyze_image(
    file: UploadFile = File(...),
    message: str = Form(default="Describe this image."),
    user: dict = Depends(get_current_user)
):

    allowed_types = {
        "image/jpeg",
        "image/png",
        "image/webp"
    }

    if file.content_type not in allowed_types:
        return {
            "bot_response": "Please upload a JPG, PNG or WEBP image."
        }

    image_data = await file.read()

    if not image_data:
        return {
            "bot_response": "The uploaded image is empty."
        }

    if len(image_data) > 10 * 1024 * 1024:
        return {
            "bot_response": "Image must be smaller than 10 MB."
        }

    temp_path = None

    try:

        suffix = os.path.splitext(
            file.filename or ""
        )[1].lower()

        if suffix not in [".jpg", ".jpeg", ".png", ".webp"]:
            suffix = ".jpg"

        with tempfile.NamedTemporaryFile(
            delete=False,
            suffix=suffix
        ) as temp_file:

            temp_file.write(image_data)
            temp_path = temp_file.name

        response = ollama.chat(
            model="moondream",
            messages=[
                {
                    "role": "user",
                    "content": message or "Describe this image.",
                    "images": [temp_path]
                }
            ],
            options={"num_predict": 200}
        )

        return {
            "bot_response": response["message"]["content"],
            "file_name": file.filename
        }

    except Exception as e:

        print("Image Analysis Error:", e)

        return {
            "bot_response": "Unable to analyze this image."
        }

    finally:

        if temp_path and os.path.exists(temp_path):
            os.remove(temp_path)


# --------------------------------------------------
# DOCUMENT TEXT EXTRACTION
# --------------------------------------------------

def extract_document_text(filename, file_bytes):

    extension = os.path.splitext(filename)[1].lower()

    if extension == ".pdf":

        reader = PdfReader(io.BytesIO(file_bytes))
        pages = []

        for page_number, page in enumerate(reader.pages):

            pages.append(
                f"\n--- Page {page_number + 1} ---\n"
                + (page.extract_text() or "")
            )

        return "\n".join(pages)

    elif extension == ".docx":

        document = Document(io.BytesIO(file_bytes))

        paragraphs = [
            paragraph.text
            for paragraph in document.paragraphs
            if paragraph.text.strip()
        ]

        for table in document.tables:

            for row in table.rows:

                paragraphs.append(
                    " | ".join(
                        cell.text for cell in row.cells
                    )
                )

        return "\n".join(paragraphs)

    elif extension == ".xlsx":

        workbook = load_workbook(
            io.BytesIO(file_bytes),
            read_only=True,
            data_only=True
        )

        output = []

        try:

            for sheet in workbook.worksheets:

                output.append(f"\nSheet: {sheet.title}")

                for row in sheet.iter_rows(
                    max_row=201,
                    max_col=30,
                    values_only=True
                ):

                    values = [
                        str(value) if value is not None else ""
                        for value in row
                    ]

                    if any(values):
                        output.append(" | ".join(values))

        finally:
            workbook.close()

        return "\n".join(output)

    elif extension == ".csv":

        text = file_bytes.decode(
            "utf-8-sig",
            errors="replace"
        )

        reader = csv.reader(io.StringIO(text))

        return "\n".join(
            " | ".join(row)
            for row in list(reader)[:500]
        )

    elif extension == ".txt":

        return file_bytes.decode(
            "utf-8-sig",
            errors="replace"
        )

    else:

        raise ValueError("Unsupported file format.")


# --------------------------------------------------
# DOCUMENT ANALYSIS - AUTHENTICATED
# --------------------------------------------------

@app.post("/file")
async def analyze_file(
    file: UploadFile = File(...),
    message: str = Form(default="Summarize this document."),
    user: dict = Depends(get_current_user)
):

    allowed_extensions = {
        ".pdf", ".docx", ".xlsx", ".csv", ".txt"
    }

    filename = file.filename or "uploaded_file"

    extension = os.path.splitext(filename)[1].lower()

    if extension not in allowed_extensions:

        return {
            "bot_response": (
                "Unsupported file. Please upload PDF, DOCX, "
                "XLSX, CSV or TXT."
            )
        }

    file_bytes = await file.read()

    if not file_bytes:
        return {
            "bot_response": "The uploaded file is empty."
        }

    if len(file_bytes) > 10 * 1024 * 1024:

        return {
            "bot_response": "File must be smaller than 10 MB."
        }

    try:

        document_text = extract_document_text(
            filename,
            file_bytes
        )

        if not document_text.strip():

            return {
                "bot_response": (
                    "I could not extract readable text from this file. "
                    "It may be scanned or image-based."
                )
            }

        document_text = document_text[:20000]

        prompt = f"""
The user uploaded a file named: {filename}

Extracted document contents:
----------------------------
{document_text}
----------------------------

User's question:
{message}

Instructions:
- Answer using the uploaded document.
- Do not invent information.
- If the answer is not present, say so.
- For resumes, identify skills, experience, education and improvements.
- For Excel files, explain the data clearly.
- Use simple language and organize the answer.
"""

        answer = ask_llm(
            prompt,
            "You are a document analysis assistant. "
            "Carefully read the provided document content "
            "and answer the user's question accurately."
        )

        return {
            "bot_response": answer,
            "file_name": filename
        }

    except Exception as e:

        print("Document Analysis Error:", e)

        return {
            "bot_response": (
                "Unable to read this document. "
                "Please check the file and try again."
            )
        }
