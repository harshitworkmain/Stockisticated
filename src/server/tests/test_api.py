from datetime import date

import httpx
import psycopg
import pytest
from fastapi.testclient import TestClient

from stockisticated import db, edgar, fred, jobs, limits
from stockisticated.api import app
from stockisticated.documents import kind, published

CODE = {"Authorization": "Bearer " + "abcdefghijklmnopqrstuvwxyz"}

if "test" not in psycopg.conninfo.conninfo_to_dict(db.URL)["dbname"]:
    pytest.exit("Point DATABASE_URL at a database with 'test' in its name", 1)


@pytest.fixture(scope="module")
def client():
    with psycopg.connect(db.URL, autocommit=True) as conn:
        conn.execute("drop schema public cascade; create schema public")
    with TestClient(app) as client:
        rows = [
            (
                "NSE_EQ|INE062A01020",
                "NSE_EQ",
                "SBIN",
                "STATE BANK OF INDIA",
                "INE062A01020",
                "3045",
            ),
            (
                "BSE_EQ|INE062A01020",
                "BSE_EQ",
                "SBIN",
                "STATE BANK OF INDIA",
                "INE062A01020",
                "500112",
            ),
            ("NSE_FO|1", "NSE_FO", "SBIN FUT 27 JAN 27", "STATE BANK OF INDIA", None, "1"),
            ("BSE_INDEX|SENSEX", "BSE_INDEX", "SENSEX", "SENSEX", None, "1"),
        ]
        names = ("instrument_key", "segment", "trading_symbol", "name", "isin", "exchange_token")
        with db.pool.connection() as conn, conn.cursor() as cur:
            cur.executemany(
                "insert into instruments values (%s, %s, %s, %s, %s, %s, %s)",
                [jobs.instrument(dict(zip(names, row, strict=True))) for row in rows],
            )
        yield client


def test_search_puts_the_share_before_its_contracts(client):
    found = client.get("/v1/instruments", params={"q": "sbin"}).json()
    assert [r["segment"] for r in found] == ["nse_equity", "bse_equity", "nse_derivative"]
    assert found[0]["ids"] == {"upstox": "NSE_EQ|INE062A01020", "angel_one": "NSE:3045"}
    assert len(client.get("/v1/instruments", params={"q": "state bank"}).json()) == 3
    assert client.get("/v1/instruments", params={"q": "%"}).json() == []


def test_lists_tell_bonds_and_commodities_apart():
    row = {"instrument_key": "k", "exchange_token": "1", "trading_symbol": "S", "name": "N"}
    kind = lambda **more: (jobs.instrument(row | more) or [None] * 7)[1::5]
    assert kind(segment="NSE_EQ", instrument_type="GS") == ("bond", None)
    assert kind(segment="NSE_EQ", instrument_type="EQ") == ("nse_equity", None)
    assert kind(segment="BSE_EQ", instrument_type="F") == ("bond", None)
    expiry = date(2027, 1, 29)
    assert kind(segment="MCX_FO", instrument_type="FUT", expiry=1801247399000) == (
        "commodity",
        expiry,
    )


def test_us_list_keeps_shares_and_funds():
    nasdaq = """Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares
AAPL|Apple Inc. - Common Stock|Q|N|N|40|N|N
AACIW|Armada Acquisition Corp. III - Warrant|G|N|N|100|N|N
AACOU|Abony Acquisition Corp. I - Units|G|N|N|100|N|N
ZXZZT|NASDAQ TEST STOCK|G|Y|N|100|N|N
File Creation Time: 1231202618:01|||||||"""
    assert [row[:4] for row in jobs.us_shares(nasdaq)] == [
        ("us:AAPL", "us_equity", "AAPL", "Apple Inc.")
    ]


def test_economy_works_out_changes(client, monkeypatch):
    months = lambda id, values: {
        "seriesID": id,
        "data": [
            {"year": str(y), "period": f"M{m:02}", "value": v} for (y, m), v in values.items()
        ],
    }
    series = [
        months("CUUR0000SA0", {(2026, 1): "103.0", (2025, 12): "-", (2025, 1): "100.0"}),
        months("LNS14000000", {(2026, 1): "4.0"}),
        months("CES0000000001", {(2026, 1): "1010", (2025, 12): "1000"}),
    ]
    body = {"status": "REQUEST_SUCCEEDED", "message": [], "Results": {"series": series}}
    reply = lambda request: httpx.Response(200 if "bls" in request.url.host else 500, json=body)
    fake = lambda: httpx.Client(transport=httpx.MockTransport(reply))
    monkeypatch.setattr(jobs, "http", fake)
    jobs.load_economy()
    found = client.get("/v1/economy").json()
    assert {s["id"]: s["points"][-1] for s in found["series"]} == {
        "US_INFLATION": ["2026-01-01", 3.0],
        "US_UNEMPLOYMENT": ["2026-01-01", 4.0],
        "US_JOBS": ["2026-01-01", 10.0],
    }
    assert len(found["credits"]) == 1


def test_settings_come_from_the_keys_file(tmp_path, monkeypatch):
    monkeypatch.delenv("DATABASE_URL")
    file = tmp_path / ".env"
    assert db.setting("DATABASE_URL", file) is None
    text = "\ufeff# keys\nUPSTOX_TOKEN=x\nDATABASE_URL = 'postgresql://a:b%40c=@h/d'\n"
    file.write_text(text, "utf-8")
    assert db.setting("DATABASE_URL", file) == "postgresql://a:b%40c=@h/d"
    monkeypatch.setenv("DATABASE_URL", "first")
    assert db.setting("DATABASE_URL", file) == "first"


def test_fred_is_passed_on_and_never_saved(client, monkeypatch):
    monkeypatch.setattr(fred, "setting", lambda name: None)
    assert client.get("/v1/fred").json() == {"series": [], "credits": []}
    asked = []

    def reply(request):
        asked.append(request.url.params["api_key"])
        rows = [{"date": "2026-11-01", "value": "2.5"}, {"date": "2026-10-01", "value": "."}]
        return httpx.Response(200, json={"observations": rows})

    monkeypatch.setattr(fred, "setting", lambda name: "secret")
    monkeypatch.setattr(fred, "_client", httpx.Client(transport=httpx.MockTransport(reply)))
    for _ in range(2):
        found = client.get("/v1/fred").json()
    assert found["series"][0]["points"] == [["2026-11-01", 2.5]]
    assert asked == ["secret"] * 2 * len(fred.SERIES)
    refuse = httpx.MockTransport(lambda request: httpx.Response(400))
    monkeypatch.setattr(fred, "_client", httpx.Client(transport=refuse))
    refused = client.get("/v1/fred")
    assert refused.status_code == 502 and "secret" not in refused.text


def test_search_can_be_narrowed(client):
    found = client.get(
        "/v1/instruments", params={"q": "sbin", "segment": ["nse_derivative"]}
    ).json()
    assert [r["symbol"] for r in found] == ["SBIN FUT 27 JAN 27"]


def test_relay_only_passes_on_two_sources(client):
    ask = lambda url: client.get("/v1/relay", params={"url": url}).status_code
    assert ask("https://example.com/") == 400
    assert ask("https://api.mfapi.in/mf/1/../../x?startDate=2026-01-01&endDate=2026-01-02") == 400


def test_sync_refuses_to_overwrite_newer_data(client):
    put = lambda version, data: client.put(
        "/v1/sync", headers=CODE, json={"version": version, "data": data}
    )
    assert client.get("/v1/sync", headers=CODE).status_code == 404
    assert put(0, ["a"]).json() == {"version": 1}
    assert put(1, ["b"]).json() == {"version": 2}
    stale = put(1, ["c"])
    assert (stale.status_code, stale.json()) == (409, {"version": 2, "data": ["b"]})
    assert put(0, ["c"]).status_code == 409
    assert put(2, "x" * 70_000).status_code == 413
    assert client.get("/v1/sync", headers={"Authorization": "Bearer short"}).status_code == 401
    assert client.delete("/v1/sync", headers=CODE).status_code == 204
    assert client.get("/v1/sync", headers=CODE).status_code == 404


def test_filings_say_which_companies_are_covered(client):
    with db.pool.connection() as conn:
        conn.execute("insert into pages values ('https://x.in/ir', 'INE1', 'X', now(), null)")
        conn.execute(
            "insert into filings values ('https://x.in/a.pdf','INE1','A','https://x.in/ir',now(),false)"
        )
    body = client.get("/v1/filings", params={"isin": ["INE1", "INE2"]}).json()
    assert body["covered"] == ["INE1"]
    assert [f["title"] for f in body["filings"]] == ["A"]


def test_documents_are_dated_by_what_they_say():
    when = lambda title, url="https://x.in/a.pdf": published(title, url)
    assert when("Q2 Results 30, Oct | 2026") == (date(2026, 10, 30), "day")
    assert when("Jul 19, 2024 Performance for the quarter ended 30 Jun, 2024")[0] == date(
        2024, 7, 19
    )
    assert when("Annual", "https://x.in/2025-08/a.pdf") == (date(2025, 8, 1), "month")
    assert when("Responsibility Report 2022-23") == (date(2023, 1, 1), "year")
    assert when("Report 2016-2017", "https://x.in/2022-12/a.pdf") == (date(2017, 1, 1), "year")
    assert when("31 Feb 2026")[0] is None
    assert when("Supplier code") == (None, None)
    assert [kind(t) for t in ("Annual Report 2025", "Q1 Results", "Code of conduct", "Hello")] == [
        "annual", "results", "policy", "other",
    ]  # fmt: skip


def test_us_filings_come_from_the_sec(client, monkeypatch):
    ask = lambda: client.get("/v1/filings", params={"symbol": ["BRK.B", "NOPE"]}).json()
    monkeypatch.setattr(edgar, "setting", lambda name: None)
    assert ask() == {"covered": [], "filings": []}
    recent = {
        "form": ["8-K", "4", "10-Q/A"],
        "filingDate": ["2026-12-20", "2026-12-19", "2026-11-02"],
        "accessionNumber": ["0001-26-1", "0001-26-2", "0001-26-3"],
        "primaryDocument": ["a.htm", "b.xml", "c.htm"],
        "items": ["9.01,2.02", "", ""],
    }

    def reply(request):
        assert request.headers["user-agent"] == "Stockisticated me@example.com"
        if request.url.path.endswith("tickers.json"):
            return httpx.Response(200, json={"0": {"cik_str": 1067983, "ticker": "BRK-B"}})
        return httpx.Response(200, json={"filings": {"recent": recent}})

    monkeypatch.setattr(edgar, "setting", lambda name: "me@example.com")
    monkeypatch.setattr(edgar, "_client", httpx.Client(transport=httpx.MockTransport(reply)))
    found = ask()
    assert found["covered"] == ["BRK.B"]
    assert [(f["title"], f["kind"]) for f in found["filings"]] == [
        ("Results announced (8-K)", "results"),
        ("Quarterly report, corrected (10-Q)", "results"),
    ]
    assert found["filings"][0]["url"].endswith("/data/1067983/0001261/a.htm")


def test_documents_keeps_pdfs_and_names_them():
    html = """<a href="/r/q2-fy27_results.pdf#p"><b>Download</b></a>
              <a href="https://cdn.in/a.pdf">Annual <i>report</i> 2026</a>
              <a href="http://cdn.in/plain.pdf">not secure</a><a href="/about">About</a>"""
    assert jobs.documents(html, "https://x.in/ir/") == {
        "https://x.in/r/q2-fy27_results.pdf": "q2 fy27 results",
        "https://cdn.in/a.pdf": "Annual report 2026",
    }


def test_rate_limit(client):
    limits._clients.clear()
    codes = [client.get("/v1/instruments", params={"q": "zz"}).status_code for _ in range(130)]
    assert codes[0] == 200 and codes[-1] == 429
    limits._clients.clear()
