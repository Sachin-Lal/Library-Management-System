# Library Management System

A learning library application with a browser-based frontend served by Python FastAPI, SQLite storage, and an Excel import/export workbook.

## Backend

### Requirements

- Python 3.10 or newer
- SQLite (included with Python)
- Excel import/export support through `openpyxl`

### Setup

```powershell
cd backend
py -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
$env:PYTHONPATH = "."
uvicorn app.main:app --reload
```

Open Swagger UI at `http://127.0.0.1:8000/docs`.

On first start, the backend imports `backend/data/library_data.xlsx` into `backend/data/library_data.sqlite3`. SQLite is the live data store; the workbook is a seed/import and export format. All live table changes are validated and committed transactionally.

## Frontend

Start the backend using the setup above, then open the browser UI at
`http://127.0.0.1:8000/ui/`. It uses the same FastAPI origin as the API, so no
separate frontend server or CORS configuration is needed. The UI supports
librarian sign-in and management workflows, member registration, and the
member catalogue, loans, fines, and membership screens.

The sample workbook includes these login accounts:

| Role | Username | Password |
|---|---|---|
| Librarian | `admin` | `admin123` |
| Member | `member` | `member123` |

Export the current database state back into the workbook from `backend`:

```powershell
python -m app.excel_handler export
```

Import is allowed only into an empty database:

```powershell
python -m app.excel_handler import
```

## Tests

From the repository root:

```powershell
$env:PYTHONPATH = "backend"
python -m pytest backend/tests -q
```

## API Authentication

Protected endpoints require a bearer token returned by `POST /auth/login`:

```text
Authorization: Bearer <access-token>
```

## Workbook

SQLite is the source of truth at `backend/data/library_data.sqlite3`. Excel is not ACID-compliant, so it is used only for initial import and explicit exports. Exports replace the workbook atomically and keep a timestamped backup in `backend/data/backups`.
