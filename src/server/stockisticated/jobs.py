"""Run with `python -m stockisticated.jobs` and any of: instruments, economy, filings, cleanup."""

import gzip
import json
import re
import sys
import time
from datetime import UTC, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urldefrag, urljoin, urlsplit
from urllib.robotparser import RobotFileParser

import httpx
from psycopg.types.json import Jsonb

from .db import migrate, pool
from .economy import SOURCES

AGENT = "Stockisticated"
LISTS = "https://assets.upstox.com/market-quote/instruments/exchange/{}.json.gz"
INDIA = timezone(timedelta(hours=5, minutes=30))
US_LISTS = "https://www.nasdaqtrader.com/dynamic/SymDir/{}.txt"
FUNDS = "https://api.mfapi.in/mf"
PAGES = Path(__file__).parent / "pages.json"
SEGMENTS = {
    "NSE_EQ": ("nse_equity", "NSE:{}"),
    "BSE_EQ": ("bse_equity", "BSE:{}"),
    "NSE_FO": ("nse_derivative", "NFO:{}"),
    "BSE_FO": ("bse_derivative", "BFO:{}"),
    "NSE_INDEX": ("nse_index", "NSE:999{}"),
    "BSE_INDEX": ("bse_index", None),
    "MCX_FO": ("commodity", None),
}
# Same rules as `us_share` in the Rust engine's catalogue.rs.
US_SYMBOL = re.compile(r"[A-Z]+(\.[A-TV-Z])?")
US_OTHER = re.compile(
    r"\b(WARRANTS?|RIGHTS?|PREFERRED|PREFERENCE|NOTES|DEBENTURES)\b", re.IGNORECASE
)
US_KIND = re.compile(r" - | Common S| Ordinary S| American Depositary | Class ")
# Series the exchanges use for bonds. The Rust engine's catalogue.rs has the same list.
BONDS = {"nse_equity": re.compile("GS|SG|TB|GB|[NYZ]."), "bse_equity": re.compile("[FG]")}
BSE_INDEX_IDS = {"SENSEX": "BSE:99919000", "BANKEX": "BSE:99919012"}


def http():
    return httpx.Client(headers={"User-Agent": f"{AGENT}/0.4"}, timeout=60, follow_redirects=True)


def instrument(row):
    if row["segment"] not in SEGMENTS:
        return None
    series = row.get("instrument_type") or ""
    segment, angel_one = SEGMENTS[row["segment"]]
    if segment in BONDS and BONDS[segment].fullmatch(series):
        segment = "bond"
    expiry = row.get("expiry")
    ids = {"upstox": row["instrument_key"]}
    if angel_one:
        ids["angel_one"] = angel_one.format(row["exchange_token"])
    elif row["trading_symbol"] in BSE_INDEX_IDS:
        ids["angel_one"] = BSE_INDEX_IDS[row["trading_symbol"]]
    return (
        row["instrument_key"],
        segment,
        row["trading_symbol"],
        row["name"],
        row.get("isin"),
        Jsonb(ids),
        datetime.fromtimestamp(expiry / 1000, INDIA).date() if expiry else None,
    )


def fund(scheme):
    if not (scheme["isinGrowth"] or scheme["isinDivReinvestment"]):
        return None  # Closed schemes have no ISIN any more.
    code, name = str(scheme["schemeCode"]), scheme["schemeName"]
    ids = Jsonb({"mfapi": code})
    return (f"fund:{code}", "fund", name.split("-")[0].strip(), name, None, ids, None)


def us_shares(text):
    head, *lines = [line.split("|") for line in text.splitlines()]
    for line in lines:
        row = dict(zip(head, line, strict=False))
        symbol, name = line[0], row.get("Security Name", "").strip()
        if row.get("Test Issue") != "N" or not US_SYMBOL.fullmatch(symbol):
            continue
        if row["ETF"] != "Y":
            unit = head[0] == "Symbol" and len(symbol) == 5 and symbol.endswith("U")
            if unit or US_OTHER.search(name):
                continue
            name = US_KIND.split(name)[0].strip()
        yield (f"us:{symbol}", "us_equity", symbol, name, None, Jsonb({"alpaca": symbol}), None)


def load_instruments():
    rows = []
    kept = []
    with http() as client:
        for exchange in ("NSE", "BSE", "MCX"):
            reply = client.get(LISTS.format(exchange)).raise_for_status()
            rows += filter(None, map(instrument, json.loads(gzip.decompress(reply.content))))
        try:
            rows += filter(None, map(fund, client.get(FUNDS).raise_for_status().json()))
        except httpx.HTTPError as error:
            kept.append("fund")
            print(f"kept the old fund list: {type(error).__name__}")
        try:
            lists = [client.get(US_LISTS.format(n)) for n in ("nasdaqlisted", "otherlisted")]
            rows += {
                r[0]: r for reply in lists for r in us_shares(reply.raise_for_status().text)
            }.values()
        except httpx.HTTPError as error:
            kept.append("us_equity")
            print(f"kept the old US list: {type(error).__name__}")
    with pool.connection() as conn, conn.cursor() as cur:
        cur.execute("delete from instruments where segment <> all(%s)", (kept,))
        with cur.copy(
            "copy instruments (key, segment, symbol, name, isin, ids, expiry) from stdin"
        ) as copy:
            for row in rows:
                copy.write_row(row)
    print(f"{len(rows)} instruments")


def load_economy():
    with http() as client:
        for name, read in SOURCES.items():
            try:
                found = read(client)
            except (httpx.HTTPError, ValueError, KeyError) as error:
                print(f"{name}: kept the old values, {type(error).__name__}")
                continue
            rows = [(id, day, v) for id, points in found.items() for day, v in points.items()]
            with pool.connection() as conn, conn.cursor() as cur:
                cur.executemany(
                    """insert into economy values (%s, %s, %s, now()) on conflict (id, day)
                       do update set value = excluded.value, read_at = now()""",
                    rows,
                )
            print(f"{name}: {len(rows)} values")


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.found = []
        self.href = None
        self.text = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.href = dict(attrs).get("href")
            self.text = []

    def handle_data(self, data):
        if self.href:
            self.text.append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self.href:
            self.found.append((self.href, " ".join("".join(self.text).split())))
            self.href = None


def documents(html, page):
    links = Links()
    links.feed(html)
    found = {}
    for href, text in links.found:
        url = urldefrag(urljoin(page, href.strip())).url
        parts = urlsplit(url)
        if parts.scheme != "https" or not parts.path.lower().endswith(".pdf"):
            continue
        name = unquote(Path(parts.path).stem).replace("-", " ").replace("_", " ")
        useful = len(text) > 8 and text.lower() not in ("download", "download pdf", "read more")
        found.setdefault(url, (text if useful else name)[:300])
    return found


def allowed(client, url):
    parts = urlsplit(url)
    robots = RobotFileParser()
    reply = client.get(f"{parts.scheme}://{parts.netloc}/robots.txt")
    if reply.status_code >= 500:
        return False
    robots.parse(reply.text.splitlines() if reply.is_success else [])
    return robots.can_fetch(AGENT, url)


def read_page(client, conn, page):
    if not allowed(client, page["url"]):
        return "robots.txt doesn't allow it"
    reply = client.get(page["url"])
    if not reply.is_success:
        return f"HTTP {reply.status_code}"
    found = documents(reply.text, str(reply.url))
    if not found:
        return "no documents found"
    with conn.cursor() as cur:
        cur.executemany(
            """insert into filings (url, isin, title, page, backlog)
               values (%s, %s, %s, %s, %s) on conflict do nothing""",
            [
                (url, page["isin"], title, page["url"], page["last_read"] is None)
                for url, title in found.items()
            ],
        )
    return None


def load_filings():
    with pool.connection() as conn:
        for page in json.loads(PAGES.read_text()):
            conn.execute(
                """insert into pages (url, isin, company) values (%(url)s, %(isin)s, %(company)s)
                   on conflict (url) do update set isin = excluded.isin, company = excluded.company""",
                page,
            )
        pages = conn.execute("select * from pages").fetchall()
    with http() as client:
        for page in pages:
            with pool.connection() as conn:
                try:
                    problem = read_page(client, conn, page)
                except httpx.HTTPError as error:
                    problem = type(error).__name__
                read_at = page["last_read"] if problem else datetime.now(UTC)
                conn.execute(
                    "update pages set last_read = %s, problem = %s where url = %s",
                    (read_at, problem, page["url"]),
                )
            print(f"{page['company']}: {problem or 'ok'}")
            time.sleep(2)


def cleanup():
    with pool.connection() as conn:
        conn.execute("delete from sync where updated_at < now() - interval '1 year'")


JOBS = {
    "instruments": load_instruments,
    "economy": load_economy,
    "filings": load_filings,
    "cleanup": cleanup,
}

if __name__ == "__main__":
    migrate()
    with pool:
        for job in sys.argv[1:]:
            JOBS[job]()
