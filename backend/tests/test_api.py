import sqlite3
from datetime import date

import pytest
from fastapi.testclient import TestClient

import app.config as config
import app.database as database
from app.main import app


@pytest.fixture(autouse=True)
def isolated_database(tmp_path, monkeypatch):
    database_path = tmp_path / "library_data.sqlite3"
    monkeypatch.setattr(config, "DATABASE_PATH", database_path)
    monkeypatch.setattr(database, "DATABASE_PATH", database_path)
    database.initialize_database()
    yield


@pytest.fixture
def client():
    return TestClient(app)


def login(client, username, password):
    response = client.post("/auth/login", json={"username": username, "password": password})
    assert response.status_code == 200
    return response.json()["access_token"]


def librarian_headers(client):
    token = login(client, "admin", "admin123")
    return {"Authorization": f"Bearer {token}"}


def test_login_and_role_access(client):
    headers = librarian_headers(client)
    response = client.get("/members", headers=headers)
    assert response.status_code == 200
    member_token = login(client, "member", "member123")
    member_headers = {"Authorization": f"Bearer {member_token}"}
    assert client.get("/members", headers=member_headers).status_code == 403


def test_member_can_view_only_own_membership(client):
    member_token = login(client, "member", "member123")
    member_headers = {"Authorization": f"Bearer {member_token}"}

    assert client.get("/members/M001", headers=member_headers).status_code == 200
    assert client.get("/members/M002", headers=member_headers).status_code == 403
    assert client.get("/members/M002", headers=librarian_headers(client)).status_code == 200


def test_registration_approval_and_borrow_workflow(client):
    registration = client.post("/auth/register", json={
        "FName": "Alex",
        "LName": "Reader",
        "phone": "1234567890",
        "email": "alex@example.com",
        "address": "Library Road",
        "username": "alex",
        "password": "reader123",
    })
    assert registration.status_code == 201
    rid = registration.json()["RID"]

    headers = librarian_headers(client)
    approved = client.patch(f"/auth/registrations/{rid}/approve", headers=headers)
    assert approved.status_code == 200
    mid = approved.json()["MID"]

    token = login(client, "alex", "reader123")
    member_headers = {"Authorization": f"Bearer {token}"}
    request = client.post("/borrow/request", json={"bid": "B001"}, headers=member_headers)
    assert request.status_code == 201
    tid = request.json()["TID"]

    approval = client.patch(f"/borrow/{tid}/approve", headers=headers)
    assert approval.status_code == 200
    book = client.get("/books/B001", headers=headers).json()
    assert book["AvailableCopies"] == 4

    returned = client.post(
        f"/borrow/{tid}/return",
        json={"return_date": date.today().isoformat()},
        headers=headers,
    )
    assert returned.status_code == 200
    book = client.get("/books/B001", headers=headers).json()
    assert book["AvailableCopies"] == 5


def test_update_book_accepts_book_response_field_names(client):
    headers = librarian_headers(client)
    response = client.put(
        "/books/B001",
        json={
            "Name": "Updated Python Basics",
            "Author": "Updated Author",
            "Publisher": "Updated Press",
            "TotalCopies": 7,
        },
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["Name"] == "Updated Python Basics"
    assert response.json()["Author"] == "Updated Author"
    assert response.json()["Publisher"] == "Updated Press"
    assert response.json()["TotalCopies"] == 7
    assert response.json()["AvailableCopies"] == 7


def test_database_transaction_rolls_back_related_writes():
    with pytest.raises(RuntimeError):
        with database.transaction():
            database.append_row("Books", {
                "BID": "B999",
                "Name": "Temporary Book",
                "Author": "Test Author",
                "Publisher": "Test Press",
                "TotalCopies": 1,
                "AvailableCopies": 1,
                "Status": "Active",
            })
            database.append_row("BorrowList", {
                "TID": "T999",
                "MID": "M001",
                "BID": "B999",
                "Status": "Pending",
                "RequestDate": date.today(),
            })
            raise RuntimeError("force rollback")

    assert database.find_row("Books", "BID", "B999") is None
    assert database.find_row("BorrowList", "TID", "T999") is None


def test_database_rejects_invalid_book_availability():
    with pytest.raises(sqlite3.IntegrityError):
        database.append_row("Books", {
            "BID": "B998",
            "Name": "Invalid Book",
            "Author": "Test Author",
            "Publisher": "Test Press",
            "TotalCopies": 1,
            "AvailableCopies": 2,
            "Status": "Active",
        })

    assert database.find_row("Books", "BID", "B998") is None


def test_database_rejects_book_count_that_disagrees_with_active_loans():
    with pytest.raises(sqlite3.IntegrityError):
        with database.transaction():
            database.append_row("BorrowList", {
                "TID": "T998",
                "MID": "M001",
                "BID": "B001",
                "BDate": date.today(),
                "DueDate": date.today(),
                "Status": "Approved",
                "RequestDate": date.today(),
            })

    assert database.find_row("BorrowList", "TID", "T998") is None
