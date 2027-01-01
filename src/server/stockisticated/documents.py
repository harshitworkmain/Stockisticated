"""What a document is and when it came out. Company pages give neither, so both come from its title and address."""

import re
from datetime import date

MONTHS = ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
MONTH = rf"({'|'.join(MONTHS)})[a-z]*"
DAY_FIRST = re.compile(rf"\b(\d{{1,2}}),?[ .-]*{MONTH},?[ |.-]*(20\d\d)\b", re.IGNORECASE)
MONTH_FIRST = re.compile(rf"\b{MONTH}\.? (\d{{1,2}}),? (20\d\d)\b", re.IGNORECASE)
FOLDER = re.compile(r"/(20\d\d)[-/](0[1-9]|1[0-2])/")
YEARS = re.compile(r"\b(20\d\d) ?- ?(?:20)?(\d\d)\b")
YEAR = re.compile(r"\b(20\d\d)\b")

KINDS = [
    ("annual", r"annual report|integrated report|form 20-f|10-k"),
    ("results", r"results?\b|financial [hprs]|quarter|\bq[1-4]\b|earnings|10-q|balance sheet"),
    ("meeting", r"\bagm\b|general meeting|shareholder|notice|postal ballot|proxy"),
    ("policy", r"policy|policies|code of|statement|csr|responsibility|sustainab"),
]


def kind(title):
    return next((k for k, words in KINDS if re.search(words, title, re.IGNORECASE)), "other")


def day(year, month, number):
    try:
        return date(year, month, number)
    except ValueError:
        return None


def published(title, url):
    """A full date in the title, or the month the file was put online, or else the year it is about."""
    if found := MONTH_FIRST.search(title):
        month, number, year = found.groups()
        return day(int(year), MONTHS.index(month[:3].lower()) + 1, int(number)), "day"
    if found := DAY_FIRST.search(title):
        number, month, year = found.groups()
        return day(int(year), MONTHS.index(month[:3].lower()) + 1, int(number)), "day"
    about = None
    if found := YEARS.search(title):
        about = date(2000 + int(found[2]), 1, 1)
    elif found := YEAR.search(title):
        about = date(int(found[1]), 1, 1)
    # Old reports are often put online again years later.
    if (found := FOLDER.search(url)) and (about is None or int(found[1]) == about.year):
        return date(int(found[1]), int(found[2]), 1), "month"
    return about, about and "year"


def described(row):
    when, precision = published(row["title"], row["url"])
    title = row["title"].replace("(PDF)", "")
    if when and precision == "day":
        title = (MONTH_FIRST if MONTH_FIRST.search(title) else DAY_FIRST).sub("", title, count=1)
    title = re.sub(r"[\s|]+", " ", title).strip(" -,")
    return row | {
        "title": title or row["title"],
        "kind": kind(row["title"]),
        "date": when,
        "precision": precision if when else None,
    }
