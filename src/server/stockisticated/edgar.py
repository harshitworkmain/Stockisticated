"""Official filings of US companies, from the SEC's EDGAR. The SEC asks automated readers for a contact address."""

import time
from datetime import date, timedelta

import httpx

from .db import setting

COMPANIES = "https://www.sec.gov/files/company_tickers.json"
FILINGS = "https://data.sec.gov/submissions/CIK{:010}.json"
DOCUMENT = "https://www.sec.gov/Archives/edgar/data/{}/{}/{}"
PAGE = "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK={}&owner=exclude"
KEEP_COMPANIES = 86_400
KEEP_FILINGS = 1800
EACH = 40

FORMS = {
    "10-K": ("Annual report", "annual"),
    "20-F": ("Annual report", "annual"),
    "40-F": ("Annual report", "annual"),
    "10-Q": ("Quarterly report", "results"),
    "6-K": ("Report from a foreign company", "news"),
    "8-K": ("News", "news"),
    "DEF 14A": ("Shareholder meeting papers", "meeting"),
}
# Parts of an 8-K, most telling first.
NEWS = {
    "2.02": ("Results announced", "results"),
    "1.03": ("Bankruptcy", "news"),
    "4.02": ("Earlier accounts can't be relied on", "news"),
    "2.01": ("Bought or sold a business", "news"),
    "1.01": ("Signed a major agreement", "news"),
    "1.02": ("Ended a major agreement", "news"),
    "2.05": ("Cost-cutting plan", "news"),
    "5.02": ("Change in directors or top managers", "news"),
    "5.07": ("Shareholder vote results", "meeting"),
    "2.03": ("New debt", "news"),
    "7.01": ("Information for investors", "news"),
    "8.01": ("Other news", "news"),
}

_client = httpx.Client(timeout=15)
_kept: dict[str, tuple[float, object]] = {}


def read(url, contact, keep):
    at, body = _kept.get(url, (0, None))
    if body is None or time.monotonic() - at > keep:
        headers = {"User-Agent": f"Stockisticated {contact}"}
        body = _client.get(url, headers=headers).raise_for_status().json()
        _kept[url] = (time.monotonic(), body)
        if len(_kept) > 200:
            _kept.pop(next(iter(_kept)))
    return body


def titled(form, items):
    title, kind = FORMS[form.removesuffix("/A")]
    if form.startswith("8-K"):
        codes = items.split(",")
        title, kind = next((NEWS[code] for code in NEWS if code in codes), (title, kind))
    return (
        f"{title}{', corrected' if form.endswith('/A') else ''} ({form.removesuffix('/A')})",
        kind,
    )


def filings(symbols):
    """Filings by ticker, and the tickers that could be read."""
    contact = setting("SEC_CONTACT")
    if not contact or not symbols:
        return [], []
    try:
        listed = read(COMPANIES, contact, KEEP_COMPANIES).values()
    except (httpx.HTTPError, ValueError):
        return [], []
    numbers = {row["ticker"]: row["cik_str"] for row in listed}
    found, covered = [], []
    for symbol in symbols:
        number = numbers.get(symbol.replace(".", "-"))
        if number is None:
            continue
        try:
            recent = read(FILINGS.format(number), contact, KEEP_FILINGS)["filings"]["recent"]
        except (httpx.HTTPError, ValueError, KeyError):
            continue
        covered.append(symbol)
        names = ("form", "filingDate", "accessionNumber", "primaryDocument", "items")
        rows = zip(*(recent[name] for name in names), strict=True)
        kept = [row for row in rows if row[0].removesuffix("/A") in FORMS and row[3]][:EACH]
        for form, filed, accession, document, items in kept:
            title, kind = titled(form, items)
            found.append(
                {
                    "isin": None,
                    "symbol": symbol,
                    "title": title,
                    "kind": kind,
                    "url": DOCUMENT.format(number, accession.replace("-", ""), document),
                    "page": PAGE.format(number),
                    "first_seen": filed,
                    "date": filed,
                    "precision": "day",
                    "backlog": date.fromisoformat(filed) < date.today() - timedelta(days=30),
                }
            )
    return found, covered
