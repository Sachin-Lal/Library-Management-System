import sqlite3
import threading
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import date, datetime
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

from .config import DATABASE_PATH, MAX_ACTIVE_LOANS


HEADERS = {
    "Books": ["BID", "Name", "Author", "Publisher", "TotalCopies", "AvailableCopies", "Status"],
    "Members": ["MID", "FName", "LName", "Phone", "Email", "Address", "JoinDate", "ExpiryDate", "Status"],
    "BorrowList": ["TID", "MID", "BID", "BDate", "DueDate", "RDate", "Status", "RequestDate"],
    "LateList": ["LID", "TID", "DaysLate", "FineDue", "AmountPaid", "PaymentStatus"],
    "Accounts": ["UID", "Username", "PasswordHash", "Role", "MID", "Status"],
    "RegistrationRequests": [
        "RID", "FName", "LName", "Phone", "Email", "Address", "RequestDate",
        "MembershipPayment", "Status", "Username", "PasswordHash",
    ],
}

_SCHEMA = """
CREATE TABLE IF NOT EXISTS Books (
    BID TEXT PRIMARY KEY,
    Name TEXT NOT NULL CHECK (length(trim(Name)) > 0),
    Author TEXT NOT NULL CHECK (length(trim(Author)) > 0),
    Publisher TEXT NOT NULL CHECK (length(trim(Publisher)) > 0),
    TotalCopies INTEGER NOT NULL CHECK (TotalCopies > 0),
    AvailableCopies INTEGER NOT NULL CHECK (AvailableCopies >= 0 AND AvailableCopies <= TotalCopies),
    Status TEXT NOT NULL CHECK (Status IN ('Active', 'Inactive'))
);
CREATE TABLE IF NOT EXISTS Members (
    MID TEXT PRIMARY KEY,
    FName TEXT NOT NULL CHECK (length(trim(FName)) > 0),
    LName TEXT NOT NULL CHECK (length(trim(LName)) > 0),
    Phone TEXT NOT NULL CHECK (length(trim(Phone)) > 0),
    Email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    Address TEXT NOT NULL CHECK (length(trim(Address)) > 0),
    JoinDate TEXT NOT NULL,
    ExpiryDate TEXT NOT NULL,
    Status TEXT NOT NULL CHECK (Status IN ('Active', 'Inactive')),
    CHECK (date(ExpiryDate) >= date(JoinDate))
);
CREATE TABLE IF NOT EXISTS BorrowList (
    TID TEXT PRIMARY KEY,
    MID TEXT NOT NULL REFERENCES Members(MID),
    BID TEXT NOT NULL REFERENCES Books(BID),
    BDate TEXT,
    DueDate TEXT,
    RDate TEXT,
    Status TEXT NOT NULL CHECK (Status IN ('Pending', 'Approved', 'Rejected', 'Returned')),
    RequestDate TEXT NOT NULL,
    CHECK (
        (Status IN ('Pending', 'Rejected') AND BDate IS NULL AND DueDate IS NULL AND RDate IS NULL)
        OR (Status = 'Approved' AND BDate IS NOT NULL AND DueDate IS NOT NULL AND RDate IS NULL
            AND date(DueDate) >= date(BDate))
        OR (Status = 'Returned' AND BDate IS NOT NULL AND DueDate IS NOT NULL AND RDate IS NOT NULL
            AND date(DueDate) >= date(BDate) AND date(RDate) >= date(BDate))
    )
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_borrowlist_one_open_book_per_member
    ON BorrowList(MID, BID) WHERE Status IN ('Pending', 'Approved');
CREATE TABLE IF NOT EXISTS LateList (
    LID TEXT PRIMARY KEY,
    TID TEXT NOT NULL UNIQUE REFERENCES BorrowList(TID),
    DaysLate INTEGER NOT NULL CHECK (DaysLate >= 0),
    FineDue REAL NOT NULL CHECK (FineDue >= 0),
    AmountPaid REAL NOT NULL CHECK (AmountPaid >= 0 AND AmountPaid <= FineDue),
    PaymentStatus TEXT NOT NULL CHECK (PaymentStatus IN ('Unpaid', 'Partial', 'Paid')),
    CHECK (
        (PaymentStatus = 'Unpaid' AND FineDue > 0 AND AmountPaid = 0)
        OR (PaymentStatus = 'Partial' AND AmountPaid > 0 AND AmountPaid < FineDue)
        OR (PaymentStatus = 'Paid' AND AmountPaid = FineDue)
    )
);
CREATE TABLE IF NOT EXISTS Accounts (
    UID TEXT PRIMARY KEY,
    Username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    PasswordHash TEXT NOT NULL,
    Role TEXT NOT NULL CHECK (Role IN ('Librarian', 'Member')),
    MID TEXT UNIQUE REFERENCES Members(MID),
    Status TEXT NOT NULL CHECK (Status IN ('Active', 'Inactive')),
    CHECK ((Role = 'Librarian' AND MID IS NULL) OR (Role = 'Member' AND MID IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS RegistrationRequests (
    RID TEXT PRIMARY KEY,
    FName TEXT NOT NULL CHECK (length(trim(FName)) > 0),
    LName TEXT NOT NULL CHECK (length(trim(LName)) > 0),
    Phone TEXT NOT NULL CHECK (length(trim(Phone)) > 0),
    Email TEXT NOT NULL COLLATE NOCASE,
    Address TEXT NOT NULL CHECK (length(trim(Address)) > 0),
    RequestDate TEXT NOT NULL,
    MembershipPayment REAL NOT NULL CHECK (MembershipPayment >= 0),
    Status TEXT NOT NULL CHECK (Status IN ('Pending', 'Approved', 'Rejected')),
    Username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    PasswordHash TEXT NOT NULL
);
"""

_current_connection: ContextVar[Optional[sqlite3.Connection]] = ContextVar(
    "library_database_connection", default=None
)
_write_lock = threading.RLock()


def _connect() -> sqlite3.Connection:
    path = Path(DATABASE_PATH)
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(str(path), timeout=30, isolation_level=None)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA busy_timeout = 30000")
    connection.execute("PRAGMA synchronous = FULL")
    return connection


@contextmanager
def transaction() -> Iterator[None]:
    existing = _current_connection.get()
    if existing is not None:
        yield
        return

    with _write_lock:
        connection = _connect()
        token = _current_connection.set(connection)
        try:
            connection.execute("BEGIN IMMEDIATE")
            yield
            _validate_invariants(connection)
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            _current_connection.reset(token)
            connection.close()


@contextmanager
def _connection_scope(write: bool = False) -> Iterator[sqlite3.Connection]:
    existing = _current_connection.get()
    if existing is not None:
        yield existing
        return

    if write:
        with transaction():
            connection = _current_connection.get()
            if connection is None:
                raise RuntimeError("Database transaction did not provide a connection")
            yield connection
        return

    connection = _connect()
    try:
        yield connection
    finally:
        connection.close()


def initialize_database(seed_from_workbook: bool = True) -> None:
    with _write_lock:
        connection = _connect()
        try:
            connection.execute("PRAGMA journal_mode = WAL")
            connection.executescript(_SCHEMA)
        finally:
            connection.close()

    if seed_from_workbook and is_empty():
        from .excel_handler import import_workbook

        import_workbook()


def is_empty() -> bool:
    with _connection_scope() as connection:
        for table_name in HEADERS:
            count = connection.execute(
                f'SELECT COUNT(*) FROM "{table_name}"'
            ).fetchone()[0]
            if count:
                return False
    return True


def _serialize(value: Any) -> Any:
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    return value


def _validate_table(table_name: str) -> List[str]:
    if table_name not in HEADERS:
        raise ValueError(f"Unknown table {table_name}")
    return HEADERS[table_name]


def _validate_column(table_name: str, column: str) -> None:
    if column not in _validate_table(table_name):
        raise ValueError(f"Unknown column {column} in {table_name}")


def _to_dict(row: sqlite3.Row) -> Dict[str, Any]:
    return {key: row[key] for key in row.keys()}


def _validate_invariants(connection: sqlite3.Connection) -> None:
    checks = [
        (
            """SELECT BID FROM Books b
               WHERE AvailableCopies != TotalCopies - (
                   SELECT COUNT(*) FROM BorrowList l
                   WHERE l.BID = b.BID AND l.Status = 'Approved'
               ) LIMIT 1""",
            "Available book copies do not match approved loans",
        ),
        (
            """SELECT MID FROM BorrowList
               WHERE Status = 'Approved'
               GROUP BY MID HAVING COUNT(*) > ? LIMIT 1""",
            "A member exceeds the active-loan limit",
            (MAX_ACTIVE_LOANS,),
        ),
        (
            """SELECT m.MID FROM Members m LEFT JOIN Accounts a ON a.MID = m.MID
               WHERE a.UID IS NULL OR a.Status != m.Status LIMIT 1""",
            "A member account is missing or has a mismatched status",
        ),
        (
            """SELECT f.LID FROM LateList f JOIN BorrowList l ON l.TID = f.TID
               WHERE l.Status NOT IN ('Approved', 'Returned') LIMIT 1""",
            "A fine is attached to a loan that is not active or returned",
        ),
        (
            """SELECT r.RID FROM RegistrationRequests r
               WHERE r.Status = 'Approved' AND NOT EXISTS (
                   SELECT 1 FROM Members m JOIN Accounts a ON a.MID = m.MID
                   WHERE m.Email = r.Email AND a.Username = r.Username
               ) LIMIT 1""",
            "An approved registration has no matching member account",
        ),
    ]
    for check in checks:
        query, message = check[:2]
        parameters = check[2] if len(check) == 3 else ()
        if connection.execute(query, parameters).fetchone():
            raise sqlite3.IntegrityError(message)


def read_rows(table_name: str) -> List[Dict[str, Any]]:
    headers = _validate_table(table_name)
    columns = ", ".join(f'"{header}"' for header in headers)
    with _connection_scope() as connection:
        rows = connection.execute(
            f'SELECT {columns} FROM "{table_name}" ORDER BY "{headers[0]}"'
        ).fetchall()
    return [_to_dict(row) for row in rows]


def find_row(table_name: str, column: str, value: Any) -> Optional[Dict[str, Any]]:
    _validate_column(table_name, column)
    with _connection_scope() as connection:
        row = connection.execute(
            f'SELECT * FROM "{table_name}" WHERE "{column}" = ? LIMIT 1',
            (_serialize(value),),
        ).fetchone()
    return _to_dict(row) if row is not None else None


def find_rows(table_name: str, column: str, value: Any) -> List[Dict[str, Any]]:
    _validate_column(table_name, column)
    with _connection_scope() as connection:
        rows = connection.execute(
            f'SELECT * FROM "{table_name}" WHERE "{column}" = ?',
            (_serialize(value),),
        ).fetchall()
    return [_to_dict(row) for row in rows]


def next_id(table_name: str, id_column: str, prefix: str) -> str:
    _validate_column(table_name, id_column)
    numbers = []
    for row in read_rows(table_name):
        raw = str(row.get(id_column, ""))
        if raw.startswith(prefix):
            suffix = raw[len(prefix):]
            if suffix.isdigit():
                numbers.append(int(suffix))
    return f"{prefix}{max(numbers, default=0) + 1:03d}"


def append_row(table_name: str, row: Dict[str, Any]) -> Dict[str, Any]:
    headers = _validate_table(table_name)
    unknown_columns = set(row) - set(headers)
    if unknown_columns:
        raise ValueError(f"Unknown columns in {table_name}: {', '.join(sorted(unknown_columns))}")
    values = [_serialize(row.get(header)) for header in headers]
    columns = ", ".join(f'"{header}"' for header in headers)
    with _connection_scope(write=True) as connection:
        connection.execute(
            f'INSERT INTO "{table_name}" ({columns}) '
            f'VALUES ({", ".join("?" for _ in headers)})',
            values,
        )
    return find_row(table_name, headers[0], row[headers[0]]) or row


def update_row(
    table_name: str,
    id_column: str,
    id_value: str,
    changes: Dict[str, Any],
) -> Optional[Dict[str, Any]]:
    _validate_column(table_name, id_column)
    headers = _validate_table(table_name)
    unknown_columns = set(changes) - set(headers)
    if unknown_columns:
        raise ValueError(f"Unknown columns in {table_name}: {', '.join(sorted(unknown_columns))}")
    if not changes:
        return find_row(table_name, id_column, id_value)

    assignments = ", ".join(f'"{column}" = ?' for column in changes)
    values = [_serialize(value) for value in changes.values()]
    with _connection_scope(write=True) as connection:
        cursor = connection.execute(
            f'UPDATE "{table_name}" SET {assignments} WHERE "{id_column}" = ?',
            values + [id_value],
        )
        if cursor.rowcount == 0:
            return None
    return find_row(table_name, id_column, id_value)


def parse_date(value: Any) -> Optional[date]:
    if value in (None, ""):
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value))
