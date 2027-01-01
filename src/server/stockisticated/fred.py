"""FRED figures, read when someone looks at them. Its terms bar keeping them, so nothing is saved or cached."""

from concurrent.futures import ThreadPoolExecutor

import httpx
from fastapi import HTTPException, Response

from .db import setting

URL = "https://api.stlouisfed.org/fred/series/observations"
# Only series made by public offices, never ones owned by a company. "pc1" is the change from a year earlier.
SERIES = [
    ("T10Y2Y", "United States, 10-year yield minus 2-year", "%", "lin", "day"),
    ("INDPRO", "United States, industrial output over 12 months", "%", "pc1", "month"),
    ("RSAFS", "United States, retail sales over 12 months", "%", "pc1", "month"),
    ("M2SL", "United States, money supply over 12 months", "%", "pc1", "month"),
    ("HOUST", "United States, homes started, yearly rate", "thousand", "lin", "month"),
    ("ICSA", "United States, new jobless claims in the week", "one", "lin", "day"),
]
NOTICE = {
    "text": "This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank"
    " of St. Louis. By using these figures you agree to the FRED® API Terms of Use.",
    "url": "https://fred.stlouisfed.org/docs/api/terms_of_use.html",
}

_client = httpx.Client(headers={"User-Agent": "Stockisticated/0.4"}, timeout=10)


def read(key, series):
    id, name, unit, change, period = series
    query = {
        "series_id": id,
        "api_key": key,
        "file_type": "json",
        "units": change,
        "sort_order": "desc",
        "limit": {"T10Y2Y": 260, "ICSA": 52}.get(id, 13),
    }
    rows = _client.get(URL, params=query).raise_for_status().json()["observations"]
    points = [(r["date"], float(r["value"])) for r in reversed(rows) if r["value"] != "."]
    return {"id": id, "name": name, "unit": unit, "period": period, "points": points}


def fred(response: Response):
    response.headers["Cache-Control"] = "no-store"
    key = setting("FRED_API_KEY")
    if not key:
        return {"series": [], "credits": []}
    try:
        with ThreadPoolExecutor(len(SERIES)) as together:
            found = list(together.map(lambda series: read(key, series), SERIES))
    except (httpx.HTTPError, KeyError, ValueError) as error:
        if isinstance(error, httpx.HTTPStatusError):
            print(f"FRED answered {error.response.status_code}. 400 means it doesn't know the key.")
        # The original error holds the address, and with it the key.
        raise HTTPException(502, "FRED didn't answer") from None
    return {"series": [s for s in found if s["points"]], "credits": [NOTICE]}
