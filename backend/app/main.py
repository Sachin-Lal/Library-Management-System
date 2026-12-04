from contextlib import asynccontextmanager
import sqlite3
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .database import initialize_database
from .routes import auth, books, borrowing, fines, members


@asynccontextmanager
async def lifespan(app: FastAPI):
    initialize_database()
    yield


app = FastAPI(title="Library Management System", version="1.0.0", lifespan=lifespan)


@app.exception_handler(sqlite3.IntegrityError)
async def integrity_error_handler(request: Request, exc: sqlite3.IntegrityError) -> JSONResponse:
    return JSONResponse(status_code=409, content={"detail": "The requested change violates a data integrity constraint"})


@app.get("/")
def root() -> dict:
    return {"message": "Library Management System API"}


app.include_router(auth.router)
app.include_router(members.router)
app.include_router(books.router)
app.include_router(borrowing.router)
app.include_router(fines.router)
app.mount(
    "/ui",
    StaticFiles(directory=Path(__file__).resolve().parents[2] / "frontend", html=True),
    name="frontend",
)
