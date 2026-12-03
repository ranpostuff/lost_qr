#!/usr/bin/env python3
"""
Convert a class-list spreadsheet into the ASTIG Student Bulk Import format.

The source file can have any number of columns, in any order. The script finds
the header row and the columns it needs by looking at the header text, then
writes them into a copy of the ASTIG template (so the template's headers,
widths and Instructions sheet are kept as-is).

Usage:
    python convert_to_astig.py SOURCE.xlsx TEMPLATE.xlsx [-o OUTPUT.xlsx]
    python convert_to_astig.py SOURCE.xlsx TEMPLATE.xlsx --no-leading-zero

What it looks for in the source
-------------------------------
  * Name   - either ONE combined column ("Name of Student (Last Name, First
             Name, Middle Name)") or separate First / Middle / Last columns.
  * LRN
  * Parent phone / mobile
  * Parent email

Name parsing (combined column)
------------------------------
  "LAST, FIRST, MIDDLE"        -> Last / First / Middle
  "LAST, FIRST M."             -> trailing initial becomes Middle
  "LAST, FIRST SECOND"         -> both stay in First Name, no Middle
  "LAST, FIRST – " / extra spaces / stray dashes -> cleaned up
  Suffixes (Jr., Sr., II, III, IV ...) go to the Extension column.
"""

import argparse
import re
import sys
from copy import copy
from pathlib import Path

from openpyxl import load_workbook

# --------------------------------------------------------------------------- #
# Header detection
# --------------------------------------------------------------------------- #

# Each target field -> list of regexes tried against the normalised header text.
# Order matters: more specific patterns first.
FIELD_PATTERNS = {
    "lrn": [r"\blrn\b", r"learner.*reference", r"learner.*number"],
    "first": [r"^first\s*name$", r"^given\s*name$", r"^first$"],
    "middle": [r"^middle\s*name$", r"^middle$", r"^mi$"],
    "last": [r"^last\s*name$", r"^surname$", r"^family\s*name$", r"^last$"],
    "extension": [r"^extension$", r"^suffix$", r"^ext\.?$"],
    "email": [r"e-?mail"],
    "phone": [r"phone", r"mobile", r"contact\s*(no|number)", r"cell"],
    # Combined name column: has "name" but is not a parent / first / middle / last column
    "fullname": [r"name"],
}

PARENT_WORDS = re.compile(r"parent|guardian|mother|father|mom|dad")


def norm(text):
    return re.sub(r"\s+", " ", str(text or "").strip().lower())


def match_columns(headers):
    """Return {field: column_index} (0-based) from a list of header strings."""
    found = {}
    normed = [norm(h) for h in headers]

    # Unambiguous fields first
    for field in ("lrn", "first", "middle", "last", "extension"):
        for pat in FIELD_PATTERNS[field]:
            for i, h in enumerate(normed):
                if h and i not in found.values() and re.search(pat, h):
                    # first/middle/last should not be parent columns
                    if field in ("first", "middle", "last") and PARENT_WORDS.search(h):
                        continue
                    found[field] = i
                    break
            if field in found:
                break

    # Email / phone: prefer headers that mention the parent, else any match
    for field in ("email", "phone"):
        candidates = []
        for i, h in enumerate(normed):
            if h and i not in found.values() and any(
                re.search(p, h) for p in FIELD_PATTERNS[field]
            ):
                candidates.append(i)
        parent_first = [i for i in candidates if PARENT_WORDS.search(normed[i])]
        pick = (parent_first or candidates or [None])[0]
        if pick is not None:
            found[field] = pick

    # Combined name column (only if we don't already have first + last)
    if not ("first" in found and "last" in found):
        for i, h in enumerate(normed):
            if (
                h
                and i not in found.values()
                and "name" in h
                and not PARENT_WORDS.search(h)
            ):
                found["fullname"] = i
                break

    return found


def find_header_row(ws, max_scan=15):
    """Scan the first rows and pick the one that matches the most fields."""
    best_row, best_cols = None, {}
    for r_idx, row in enumerate(ws.iter_rows(min_row=1, max_row=max_scan, values_only=True), 1):
        cols = match_columns(row)
        # A usable header row needs a name source
        has_name = "fullname" in cols or ("first" in cols and "last" in cols)
        score = len(cols) + (2 if has_name else 0)
        if has_name and score > len(best_cols) + (2 if best_row else 0):
            best_row, best_cols = r_idx, cols
    return best_row, best_cols


# --------------------------------------------------------------------------- #
# Name parsing
# --------------------------------------------------------------------------- #

SUFFIXES = {"JR", "SR", "II", "III", "IV", "V", "VI"}


def clean(text):
    """Collapse whitespace and strip stray dashes / commas from the ends."""
    text = str(text or "").replace("\u00a0", " ")
    text = re.sub(r"\s+", " ", text)
    return text.strip(" \t-–—,;")


def is_initial(token):
    return bool(re.fullmatch(r"[A-Za-zÑñ]\.?", token))


def split_suffix(first_part):
    """Pull a trailing Jr./Sr./III etc. out of a string."""
    tokens = first_part.split()
    if tokens and tokens[-1].strip(".,").upper() in SUFFIXES:
        return " ".join(tokens[:-1]), tokens[-1].strip(".,")
    return first_part, ""


def parse_name(raw):
    """
    Return (first, middle, last, extension, warning) from a combined name.
    warning is None unless the name could not be parsed confidently.
    """
    text = clean(raw)
    if not text:
        return "", "", "", "", "empty name"

    # Normalise the many dash styles that follow a name ("NOAH – ")
    text = re.sub(r"\s+[-–—]+\s*(?=,|$)", "", text)

    if "," not in text:
        # No comma: assume "FIRST [MIDDLE] LAST" and flag it for review.
        tokens = text.split()
        if len(tokens) == 1:
            return "", "", tokens[0], "", "only one word in name"
        body, ext = split_suffix(text)
        tokens = body.split()
        last = tokens[-1]
        rest = tokens[:-1]
        middle = ""
        if len(rest) > 1 and is_initial(rest[-1]):
            middle = rest.pop()
        return " ".join(rest), middle, last, ext, "no comma - guessed First/Last order"

    parts = [clean(p) for p in text.split(",")]
    parts = [p for p in parts if p]

    last = parts[0]
    if len(parts) == 1:
        return "", "", last, "", "no first name found"

    last, ext = split_suffix(last)

    if len(parts) >= 3:
        # "LAST, FIRST, MIDDLE"  (anything after is folded into middle)
        first = parts[1]
        middle = " ".join(parts[2:])
        first, ext2 = split_suffix(first)
        middle, ext3 = split_suffix(middle)
        return first, middle, last, ext or ext2 or ext3, None

    # Exactly two parts: "LAST, FIRST ..." - decide whether a middle is hiding
    rest, ext2 = split_suffix(parts[1])
    tokens = rest.split()
    middle = ""
    if len(tokens) > 1 and is_initial(tokens[-1]):
        middle = tokens.pop()
    first = " ".join(tokens)
    return first, middle, last, ext or ext2, None


# --------------------------------------------------------------------------- #
# Value formatting
# --------------------------------------------------------------------------- #


def fmt_lrn(value):
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return re.sub(r"\s+", "", str(value)).lstrip("'")


def fmt_phone(value, add_leading_zero=True):
    if value is None or str(value).strip() == "":
        return ""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    digits = re.sub(r"\D", "", str(value))
    if not digits:
        return ""
    # Philippine mobiles: Excel drops the leading 0 from 09xxxxxxxxx
    if add_leading_zero:
        if len(digits) == 10 and digits.startswith("9"):
            digits = "0" + digits
        elif len(digits) == 12 and digits.startswith("639"):
            digits = "0" + digits[2:]
    return digits


def cell_text(row, idx):
    if idx is None or idx >= len(row):
        return ""
    v = row[idx]
    return "" if v is None else str(v).strip()


# --------------------------------------------------------------------------- #
# Main conversion
# --------------------------------------------------------------------------- #


def convert(source, template, output, add_leading_zero=True):
    src_wb = load_workbook(source, data_only=True)
    src_ws = src_wb.active

    header_row, cols = find_header_row(src_ws)
    if header_row is None:
        sys.exit("Could not find a header row with a student name column.")

    label = {
        k: str(src_ws.cell(header_row, v + 1).value).strip() for k, v in cols.items()
    }
    print(f"Header row: {header_row}")
    for k, v in label.items():
        print(f"  {k:<10} <- column {v!r}")

    # Open the template and locate its target sheet / header positions
    tpl_wb = load_workbook(template)
    tpl_ws = tpl_wb["Students"] if "Students" in tpl_wb.sheetnames else tpl_wb.worksheets[0]
    tpl_cols = {norm(c.value): c.column for c in tpl_ws[1] if c.value}

    def tcol(name):
        key = norm(name)
        if key not in tpl_cols:
            sys.exit(f"Template is missing expected column: {name!r}")
        return tpl_cols[key]

    c_lrn, c_first, c_mid = tcol("LRN"), tcol("First Name"), tcol("Middle Name")
    c_last, c_ext = tcol("Last Name"), tcol("Extension")
    c_phone, c_email = tcol("Parent Mobile No"), tcol("Parent Email")

    # Clear any existing data rows in the template
    if tpl_ws.max_row > 1:
        tpl_ws.delete_rows(2, tpl_ws.max_row)

    out_row = 2
    warnings = []
    for r_idx, row in enumerate(
        src_ws.iter_rows(min_row=header_row + 1, values_only=True), header_row + 1
    ):
        if all(v is None or str(v).strip() == "" for v in row):
            continue  # blank row

        # ---- name ----
        if "first" in cols and "last" in cols:
            first = clean(cell_text(row, cols["first"]))
            middle = clean(cell_text(row, cols.get("middle")))
            last = clean(cell_text(row, cols["last"]))
            ext = clean(cell_text(row, cols.get("extension")))
            warn = None
        else:
            first, middle, last, ext, warn = parse_name(cell_text(row, cols["fullname"]))

        lrn = fmt_lrn(row[cols["lrn"]] if "lrn" in cols else None)
        phone = fmt_phone(row[cols["phone"]] if "phone" in cols else None, add_leading_zero)
        email = cell_text(row, cols.get("email"))

        if not lrn:
            warn = (warn + "; " if warn else "") + "missing LRN"
        if not first:
            warn = (warn + "; " if warn else "") + "missing First Name"
        if not last:
            warn = (warn + "; " if warn else "") + "missing Last Name"
        if warn:
            warnings.append((r_idx, cell_text(row, cols.get("fullname", cols.get("last"))), warn))

        # ---- write (LRN / phone as text so Excel keeps leading zeros) ----
        for col, val, as_text in (
            (c_lrn, lrn, True),
            (c_first, first, False),
            (c_mid, middle, False),
            (c_last, last, False),
            (c_ext, ext, False),
            (c_phone, phone, True),
            (c_email, email, False),
        ):
            cell = tpl_ws.cell(out_row, col, val if val != "" else None)
            if as_text:
                cell.number_format = "@"
        out_row += 1

    # Duplicate LRN check (the importer rejects these)
    seen = {}
    for r in range(2, out_row):
        v = tpl_ws.cell(r, c_lrn).value
        if v:
            if v in seen:
                warnings.append((r, v, f"duplicate LRN (also row {seen[v]})"))
            else:
                seen[v] = r

    tpl_wb.save(output)
    print(f"\nWrote {out_row - 2} students -> {output}")
    if warnings:
        print("\nPlease double-check these rows (row numbers refer to the output sheet "
              "unless noted):")
        for r, name, w in warnings:
            print(f"  row {r}: {name!r}: {w}")
    else:
        print("No warnings.")


def main():
    ap = argparse.ArgumentParser(description="Convert a class list to the ASTIG bulk import format.")
    ap.add_argument("source", help="Source .xlsx class list")
    ap.add_argument("template", help="ASTIG_Student_Bulk_Import_Template.xlsx")
    ap.add_argument("-o", "--output", help="Output file (default: <source>_ASTIG.xlsx)")
    ap.add_argument(
        "--no-leading-zero",
        action="store_true",
        help="Do not add a leading 0 to 10-digit mobile numbers starting with 9",
    )
    args = ap.parse_args()

    out = args.output or str(Path(args.source).with_name(Path(args.source).stem + "_ASTIG.xlsx"))
    convert(args.source, args.template, out, add_leading_zero=not args.no_leading_zero)


if __name__ == "__main__":
    main()