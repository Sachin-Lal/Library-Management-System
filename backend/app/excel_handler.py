import argparse
import os
import shutil
import tempfile
from datetime import date, datetime
from pathlib import Path
from typing import Any, Dict

from openpyxl import Workbook, load_workbook
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.table import Table, TableStyleInfo

from .config import BACKUP_DIR, WORKBOOK_PATH
from .database import HEADERS, append_row, is_empty, read_rows, transaction


def _serialize(value: Any) -> Any:
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    return value


def _excel_value(sheet_name: str, header: str, value: Any) -> Any:
    date_columns = {
        "Members": {"JoinDate", "ExpiryDate"},
        "BorrowList": {"BDate", "DueDate", "RDate", "RequestDate"},
        "RegistrationRequests": {"RequestDate"},
    }
    if isinstance(value, str) and header in date_columns.get(sheet_name, set()):
        return date.fromisoformat(value)
    return value


def _apply_workbook_controls(workbook: Workbook) -> None:
    status_columns = {
        "Books": ("G", '"Active,Inactive"'),
        "Members": ("I", '"Active,Inactive"'),
        "BorrowList": ("G", '"Pending,Approved,Rejected,Returned"'),
        "LateList": ("F", '"Unpaid,Partial,Paid"'),
        "Accounts": ("D", '"Librarian,Member"'),
        "RegistrationRequests": ("I", '"Pending,Approved,Rejected"'),
    }
    for sheet_name, headers in HEADERS.items():
        sheet = workbook[sheet_name]
        sheet.freeze_panes = "A2"
        sheet.row_dimensions[1].height = 24
        for column_number, header in enumerate(headers, 1):
            letter = get_column_letter(column_number)
            sheet.column_dimensions[letter].width = min(max(len(header) + 3, 14), 36)

        if sheet.max_row > 1:
            table = Table(
                displayName=f"{sheet_name}Table",
                ref=f"A1:{get_column_letter(len(headers))}{sheet.max_row}",
            )
            table.tableStyleInfo = TableStyleInfo(
                name="TableStyleMedium2",
                showFirstColumn=False,
                showLastColumn=False,
                showRowStripes=True,
                showColumnStripes=False,
            )
            sheet.add_table(table)

        status_column, options = status_columns[sheet_name]
        status_validation = DataValidation(
            type="list",
            formula1=options,
            allow_blank=False,
            errorStyle="stop",
            errorTitle="Invalid status",
            error="Choose a status from the list.",
        )
        sheet.add_data_validation(status_validation)
        status_validation.add(f"{status_column}2:{status_column}10000")

    books = workbook["Books"]
    total_copies = DataValidation(type="whole", operator="greaterThan", formula1="0", errorStyle="stop")
    available_copies = DataValidation(
        type="custom",
        formula1="=AND(F2>=0,F2<=E2,MOD(F2,1)=0)",
        allow_blank=False,
        errorStyle="stop",
    )
    books.add_data_validation(total_copies)
    books.add_data_validation(available_copies)
    total_copies.add("E2:E10000")
    available_copies.add("F2:F10000")

    fines = workbook["LateList"]
    for column in ("C", "D"):
        nonnegative = DataValidation(
            type="decimal",
            operator="greaterThanOrEqual",
            formula1="0",
            allow_blank=False,
            errorStyle="stop",
        )
        fines.add_data_validation(nonnegative)
        nonnegative.add(f"{column}2:{column}10000")
    payment_amount = DataValidation(
        type="custom",
        formula1="=AND(E2>=0,E2<=D2)",
        allow_blank=False,
        errorStyle="stop",
    )
    fines.add_data_validation(payment_amount)
    payment_amount.add("E2:E10000")

    registration_payment = DataValidation(
        type="decimal",
        operator="greaterThanOrEqual",
        formula1="0",
        allow_blank=False,
        errorStyle="stop",
    )
    workbook["RegistrationRequests"].add_data_validation(registration_payment)
    registration_payment.add("H2:H10000")

    date_columns = {
        "Members": ("G", "H"),
        "BorrowList": ("D", "E", "F", "H"),
        "RegistrationRequests": ("G",),
    }
    for sheet_name, columns in date_columns.items():
        for column in columns:
            for cell in workbook[sheet_name][column][1:]:
                cell.number_format = "yyyy-mm-dd"


def import_workbook() -> None:
    if not WORKBOOK_PATH.is_file():
        raise FileNotFoundError(f"Excel seed workbook not found: {WORKBOOK_PATH}")
    if not is_empty():
        raise ValueError("Excel import is allowed only when the SQLite database is empty")

    workbook = load_workbook(WORKBOOK_PATH, data_only=True, read_only=True)
    try:
        missing_sheets = set(HEADERS) - set(workbook.sheetnames)
        if missing_sheets:
            raise ValueError(f"Workbook is missing sheets: {', '.join(sorted(missing_sheets))}")

        rows_by_sheet: Dict[str, list] = {}
        for sheet_name, expected_headers in HEADERS.items():
            sheet = workbook[sheet_name]
            actual_headers = [cell.value for cell in sheet[1]]
            while actual_headers and actual_headers[-1] is None:
                actual_headers.pop()
            if actual_headers != expected_headers:
                raise ValueError(f"Unexpected headers in worksheet {sheet_name}")
            rows_by_sheet[sheet_name] = [
                dict(zip(expected_headers, values))
                for values in sheet.iter_rows(min_row=2, max_col=len(expected_headers), values_only=True)
                if any(value not in (None, "") for value in values)
            ]
    finally:
        workbook.close()

    with transaction():
        if not is_empty():
            raise ValueError("Excel import is allowed only when the SQLite database is empty")
        for sheet_name, rows in rows_by_sheet.items():
            for row in rows:
                append_row(sheet_name, row)


def export_workbook(destination: Path = WORKBOOK_PATH) -> Path:
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)

    with transaction():
        workbook = Workbook()
        workbook.remove(workbook.active)
        for sheet_name, headers in HEADERS.items():
            sheet = workbook.create_sheet(sheet_name)
            sheet.append(headers)
            for row in read_rows(sheet_name):
                sheet.append([_excel_value(sheet_name, header, row.get(header)) for header in headers])

        _apply_workbook_controls(workbook)
        temporary_path = None
        try:
            with tempfile.NamedTemporaryFile(
                prefix=f".{destination.stem}-",
                suffix=".xlsx",
                dir=destination.parent,
                delete=False,
            ) as temporary:
                temporary_path = Path(temporary.name)
            workbook.save(temporary_path)
            workbook.close()

            if destination.exists():
                timestamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
                shutil.copy2(destination, BACKUP_DIR / f"{destination.stem}-{timestamp}.xlsx")
            os.replace(temporary_path, destination)
        except Exception:
            workbook.close()
            if temporary_path is not None and temporary_path.exists():
                temporary_path.unlink()
            raise

    return destination


def main() -> None:
    parser = argparse.ArgumentParser(description="Import or export the library Excel workbook")
    parser.add_argument("command", choices=("import", "export"))
    args = parser.parse_args()

    from .database import initialize_database

    initialize_database(seed_from_workbook=False)
    if args.command == "import":
        import_workbook()
    else:
        if is_empty():
            import_workbook()
        export_workbook()


if __name__ == "__main__":
    main()
