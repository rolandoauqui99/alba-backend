"""Annex II of RNE E.030:2018 (separata of El Peruano, 7 December 2018) as a TypeScript table.

Usage: generate-e030-2018-zoning.py SEPARATA.pdf SEPARATA.txt OUTPUT.ts

SEPARATA.txt is `pdftotext -enc UTF-8 SEPARATA.pdf`: the table cells pdfplumber reads lose their accented letters
(the font has no Unicode for them), and the plain text of the same file keeps them. Each name is restored from it.

The annex is a table of merged cells: a province or a zone spans its districts, and a group cut by the end of a
column goes on in the next one, where its province is named again. Columns are found by their header words, a cell
by where it lies; a merged cell covering a row reads as None, an empty cell of its own as "". Each group of
districts is checked against its "Ámbito" ("DIEZ DISTRITOS", "ÚNICO DISTRITO"...).
"""
from __future__ import annotations

import re
import sys
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

import pdfplumber

LOST = "�"
DEPARTMENTS = {
    "AMAZONAS", "ANCASH", "APURIMAC", "AREQUIPA", "AYACUCHO", "CAJAMARCA", "CALLAO", "CUSCO", "HUANCAVELICA", "HUANUCO",
    "ICA", "JUNIN", "LA LIBERTAD", "LAMBAYEQUE", "LIMA", "LORETO", "MADRE DE DIOS", "MOQUEGUA", "PASCO", "PIURA", "PUNO",
    "SAN MARTIN", "TACNA", "TUMBES", "UCAYALI",
}
COUNTS = {"UN": 1, "UNICO": 1, "DOS": 2, "TRES": 3, "CUATRO": 4, "CINCO": 5, "SEIS": 6, "SIETE": 7, "OCHO": 8, "NUEVE": 9,
          "DIEZ": 10, "ONCE": 11, "DOCE": 12, "TRECE": 13, "CATORCE": 14, "QUINCE": 15, "DIECISEIS": 16,
          "DIECISIETE": 17, "DIECIOCHO": 18, "DIECINUEVE": 19, "VEINTE": 20}
COLUMNS = ("region", "province", "district", "zone", "scope")
# The first line of each district cell that holds several districts, one per line, with no rule between them.
ONE_PER_LINE = {"COCACHACRA"}


def plain(value: str) -> str:
    text = unicodedata.normalize("NFD", value)
    return "".join(character for character in text if unicodedata.category(character) != "Mn")


def normalize(value: str) -> str:
    # A note in brackets, as "(c. de Pasco)", is not part of the name.
    value = re.sub(r"\([^)]*\)", " ", value)
    return " ".join(re.sub(r"[^A-Z0-9 " + LOST + "]", " ", plain(value).upper()).split())


class Restorer:
    """Gives back the letters a cell lost, from the plain text of the same publication; never a guess."""

    def __init__(self, text: str) -> None:
        self.text = " " + " ".join(re.sub(r"[^A-Z0-9 ]", " ", plain(text).upper()).split()) + " "

    def __call__(self, name: str) -> str:
        if LOST not in name:
            return name
        pattern = re.escape(name).replace(re.escape(LOST), "[A-Z]")
        found = set(re.findall(r"(?<= )" + pattern + r"(?= )", self.text))
        if len(found) != 1:
            raise ValueError(f"No se puede restituir {name!r}: {sorted(found)}")
        return found.pop()


# Where a region cell of the annex holds two regions with no rule between them, the drawing does not say where one
# ends: the province's region (political division of Peru) does, and the generator fails for any other.
REGION_OF_PROVINCE = {
    # Page 16: Chachapoyas, of Amazonas, drawn in the region cell of Puno, whose rule closes after it.
    "CAHACHAPOYAS": "AMAZONAS",
    # Page 25: "PIURA" and "LAMBAYEQUE" in one cell.
    "PAITA": "PIURA", "SECHURA": "PIURA", "SULLANA": "PIURA", "TALARA": "PIURA",
    "FERRENAFE": "LAMBAYEQUE", "LAMBAYEQUE": "LAMBAYEQUE", "CHICLAYO": "LAMBAYEQUE",
}


def departments_in(value: str) -> list[str]:
    """
    The regions a region cell names, in order: a cell that spans two groups repeats its name, "PASCO PASCO", a long
    one is cut, "HUANCA VELICA", and one with no rule inside holds two, "PIURA LAMBA YEQUE".
    """
    joined, found = value.replace(" ", ""), []
    while joined:
        name = next((name for name in sorted(DEPARTMENTS, key=len, reverse=True) if joined.startswith(name.replace(" ", ""))), None)
        if name is None:
            raise ValueError(f"Departamento desconocido: {value}")
        if not found or found[-1] != name:
            found.append(name)
        joined = joined[len(name.replace(" ", "")):]
    return found


def department_of(value: str, province: str | None) -> str:
    names = departments_in(value)
    region = REGION_OF_PROVINCE.get(province or "")
    if len(names) == 1 and region is None:
        return names[0]
    if region is None or (len(names) > 1 and region not in names):
        raise ValueError(f"La celda de región {names} no dice a cuál pertenece la provincia {province}: agréguela a REGION_OF_PROVINCE.")
    return region


def column_of(word: str) -> str | None:
    word = plain(word).upper().replace(LOST, "")
    if word.startswith("REGI"):
        return "region"
    if word == "PROVINCIA":
        return "province"
    if word == "DISTRITO":
        return "district"
    if word == "ZONA":
        return "zone"
    if word.endswith("MBITO"):
        return "scope"
    return None


@dataclass
class Group:
    department: str
    province: str | None
    zone: int | None
    scope: str
    districts: list[str] = field(default_factory=list)


def merged(values: list[float], tolerance: float = 1.0) -> list[float]:
    result: list[float] = []
    for value in sorted(values):
        if not result or value - result[-1] > tolerance:
            result.append(value)
    return result


def rows_of(page):
    """
    Each district of each table of the page, left table first, as {column: (text, cell)}: the text of the cell of
    that column its row lies in, and which cell it is. Columns are bounded by the long vertical rules around their
    header words, cells by the horizontal rules that cross each column: a merged cell is one cell of its column,
    whatever rows it spans, and a cell of its own with no text reads "".
    """
    words = page.extract_words()
    for index, table in enumerate(sorted(page.find_tables(), key=lambda item: item.bbox[0])):
        x0, top, x1, bottom = table.bbox
        inner = [word for word in words if x0 <= (word["x0"] + word["x1"]) / 2 <= x1 and top <= (word["top"] + word["bottom"]) / 2 <= bottom]
        headers = {}
        for word in inner:
            column = column_of(word["text"]) if word["top"] < top + 30 else None
            if column and column not in headers:
                headers[column] = word
        if not headers:
            continue
        if set(headers) != set(COLUMNS):
            raise ValueError(f"Página {page.page_number}: encabezado incompleto {sorted(headers)}")
        header_bottom = max(word["bottom"] for word in headers.values())
        # The rules are drawn cell by cell: a column rule is the x where short vertical segments add up to most of the table.
        coverage: dict[float, float] = {}
        for edge in page.edges:
            if edge["orientation"] == "v" and x0 - 1 <= edge["x0"] <= x1 + 1 and edge["bottom"] > header_bottom:
                x = next((key for key in coverage if abs(key - edge["x0"]) <= 1), edge["x0"])
                coverage[x] = coverage.get(x, 0) + edge["bottom"] - max(edge["top"], header_bottom)
        long_rules = sorted(x for x, length in coverage.items() if length > 0.5 * (bottom - header_bottom))
        spans = {}
        for column, word in headers.items():
            centre = (word["x0"] + word["x1"]) / 2
            left = max((x for x in long_rules if x <= centre), default=None)
            right = min((x for x in long_rules if x >= centre), default=None)
            if left is None or right is None:
                raise ValueError(f"Página {page.page_number}: columna {column} sin reglas")
            spans[column] = (left, right)
        cells = {}
        for column, (left, right) in spans.items():
            # Likewise a cell rule is a y where horizontal segments cover most of the column.
            widths: dict[float, float] = {}
            for edge in page.edges:
                if edge["orientation"] == "h" and header_bottom - 1 <= edge["top"] <= bottom + 1:
                    overlap = min(edge["x1"], right) - max(edge["x0"], left)
                    if overlap > 0:
                        y = next((key for key in widths if abs(key - edge["top"]) <= 1), edge["top"])
                        widths[y] = widths.get(y, 0) + overlap
            rules = merged([y for y, width in widths.items() if width > 0.6 * (right - left)])
            cells[column] = [(a, b) for a, b in zip(rules, rules[1:]) if b - a > 1]

        def text_in(column: str, cell: tuple[float, float]) -> str:
            left, right = spans[column]
            # Characters, not words: a province and a district side by side can read as one word.
            chosen = [char for char in page.chars if left <= (char["x0"] + char["x1"]) / 2 <= right and cell[0] <= (char["top"] + char["bottom"]) / 2 < cell[1]]
            text = pdfplumber.utils.extract_text(chosen) if chosen else ""
            # A cell drawn with several districts in it, one per line (page 32, Islay), reads one per line.
            lines = text.splitlines()
            if column == "district" and lines and normalize(lines[0]) in ONE_PER_LINE:
                return "|".join(normalize(line) for line in lines if normalize(line))
            return normalize(text)

        for cell in cells["district"]:
            district = text_in("district", cell)
            if not district:
                continue
            middle = (cell[0] + cell[1]) / 2
            row = {}
            for column in COLUMNS:
                own = next((item for item in cells[column] if item[0] <= middle < item[1]), None)
                if own is None:
                    raise ValueError(f"Página {page.page_number}: {district} sin celda de {column}")
                row[column] = (text_in(column, own), (page.page_number, index, column, own))
            yield row


def main() -> None:
    if len(sys.argv) != 4:
        raise SystemExit("Usage: generate-e030-2018-zoning.py SEPARATA.pdf SEPARATA.txt OUTPUT.ts")
    source, text, output = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    restore = Restorer(text.read_text(encoding="utf-8"))
    department = ""
    groups: list[Group] = []

    with pdfplumber.open(source) as pdf:
        last: tuple | None = None
        for page in pdf.pages[14:]:
            for row in rows_of(page):
                (region, _), (province, province_cell), (district, _), (zone, zone_cell), (scope, _) = (row[column] for column in COLUMNS)
                province = restore(province) if province else None
                named = province or (groups[-1].province if groups else None)
                if region:
                    department = department_of(restore(region), named)
                elif named in REGION_OF_PROVINCE:
                    department = REGION_OF_PROVINCE[named]
                if zone and zone not in ("1", "2", "3", "4"):
                    raise ValueError(f"Zona {zone!r} en {department}, página {page.page_number}: {district}")
                cells = (province_cell, zone_cell)
                if cells != last:
                    new_table = last is None or province_cell[:2] != last[0][:2]
                    same_zone = last is not None and zone_cell == last[1]
                    same_province = last is not None and province_cell == last[0]
                    current = groups[-1] if groups else None
                    last = cells
                    if same_zone:
                        # A zone cell can span two provinces: the second takes its zone.
                        groups.append(Group(department, province, current.zone, scope, []))
                    elif new_table and current and (not zone or current.zone is None) and province in (None, current.province) or (
                            new_table and current and current.province is None):
                        # A group cut by the end of a column goes on in the next, where its province, or its zone,
                        # may be named for the first time.
                        if current.province is None:
                            current.province = province
                        elif province and province != current.province:
                            raise ValueError(f"{department}/{province}: continuación de {current.province}, página {page.page_number}")
                        if zone:
                            if current.zone is not None and int(zone) != current.zone:
                                raise ValueError(f"{department}/{current.province}: zona {zone} en la continuación de la zona {current.zone}")
                            current.zone = int(zone)
                            current.scope = current.scope or scope
                    elif same_province and zone:
                        # A province cell can span two zones: the second group is of the same province.
                        groups.append(Group(department, current.province, int(zone), scope, []))
                    elif new_table and current and province is None:
                        # At the head of a column, a blank province cell is the province of the column before.
                        print(f"  página {page.page_number}: {district} sigue en {current.province}", file=sys.stderr)
                        groups.append(Group(department, current.province, int(zone), scope, []))
                    else:
                        # None: the zone, or the province, is named where the group goes on, in the next column.
                        groups.append(Group(department, province, int(zone) if zone else None, scope, []))
                groups[-1].districts.extend(restore(name) for name in district.split("|"))

    entries: dict[tuple[str, str, str], int] = {}
    for group in groups:
        if group.province is None or group.zone is None:
            raise ValueError(f"{group.department}/{group.province}: grupo sin provincia o zona ({group.districts[:3]})")
        words = group.scope.split()
        expected = COUNTS.get(words[0]) if words else None
        if expected is not None and expected != len(group.districts):
            raise ValueError(f"{group.department}/{group.province} zona {group.zone}: el ámbito dice {group.scope!r} y la tabla da {len(group.districts)}")
        for name in group.districts:
            key = (group.department, group.province, name)
            if key in entries:
                raise ValueError(f"Distrito repetido: {key}")
            entries[key] = group.zone

    lines = [
        "// Generated from Annex II of official RNE E.030:2018 (El Peruano, separata of 7 December 2018). Do not edit manually.",
        "import type { ZoningTuple } from '../edition-2026/ZoningCatalog.js';",
        "",
        "export const E030_2018_ZONING = [",
        *[f"  ['{d}', '{p}', '{n}', {z}]," for (d, p, n), z in sorted(entries.items())],
        "] as const satisfies readonly ZoningTuple[];",
        "",
    ]
    output.write_text("\n".join(lines), encoding="utf-8")
    print(f"{len(entries)} districts, {len(groups)} groups")


if __name__ == "__main__":
    main()
