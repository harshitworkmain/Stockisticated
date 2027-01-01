"""Public statistics, straight from the offices that publish them. None of them needs a key."""

from datetime import UTC, date, datetime

BLS = "https://api.bls.gov/publicAPI/v1/timeseries/data/"
NEW_YORK_FED = "https://markets.newyorkfed.org/api/rates/unsecured/effr/last/260.json"
WORLD_BANK = "https://api.worldbank.org/v2/country/IND;USA/indicator/{}"

# What to show: id, name, unit, source.
SERIES = [
    ("IN_GROWTH", "India, economic growth", "%", "world_bank"),
    ("IN_INFLATION", "India, inflation", "%", "world_bank"),
    ("US_GROWTH", "United States, economic growth", "%", "world_bank"),
    ("US_INFLATION", "United States, inflation over 12 months", "%", "bls"),
    ("US_UNEMPLOYMENT", "United States, unemployment", "%", "bls"),
    ("US_JOBS", "United States, jobs added in the month", "thousand", "bls"),
    ("US_RATE", "United States, overnight bank rate", "%", "new_york_fed"),
]

PERIODS = {"world_bank": "year", "bls": "month", "new_york_fed": "day"}

CREDITS = {
    "world_bank": (
        "World Bank, World Development Indicators, CC BY 4.0.",
        "https://data.worldbank.org",
    ),
    "bls": (
        (
            "US Bureau of Labor Statistics, retrieved {day}. Inflation and jobs added are worked out from its"
            " figures. BLS.gov cannot vouch for the data or analyses derived from these data after the data"
            " have been retrieved from BLS.gov."
        ),
        "https://www.bls.gov",
    ),
    "new_york_fed": (
        (
            "The Effective Federal Funds Rate is subject to the Terms of Use posted at newyorkfed.org. The New"
            " York Fed is not responsible for publication of it by Stockisticated, does not sanction or endorse"
            " any particular republication, and has no liability for your use."
        ),
        "https://www.newyorkfed.org/markets/reference-rates/effr",
    ),
}


def monthly(series):
    points = {}
    for row in series["data"]:
        try:
            value = float(row["value"])
        except ValueError:
            continue  # BLS writes "-" for a month it couldn't measure.
        if row["period"] != "M13":
            points[date(int(row["year"]), int(row["period"][1:]), 1)] = value
    return points


def bls(client):
    year = datetime.now(UTC).year
    ids = {"CUUR0000SA0": "prices", "LNS14000000": "unemployment", "CES0000000001": "jobs"}
    body = {"seriesid": list(ids), "startyear": str(year - 4), "endyear": str(year)}
    reply = client.post(BLS, json=body).raise_for_status().json()
    if reply["status"] != "REQUEST_SUCCEEDED":
        raise ValueError("; ".join(reply["message"]))
    found = {ids[s["seriesID"]]: monthly(s) for s in reply["Results"]["series"]}
    prices, jobs = found["prices"], found["jobs"]
    year_ago = lambda day: prices.get(day.replace(year=day.year - 1))
    month_ago = lambda day: jobs.get(date(day.year - (day.month == 1), (day.month - 2) % 12 + 1, 1))
    return {
        "US_INFLATION": {
            day: round((value / year_ago(day) - 1) * 100, 1)
            for day, value in prices.items()
            if year_ago(day)
        },
        "US_UNEMPLOYMENT": found["unemployment"],
        "US_JOBS": {day: value - month_ago(day) for day, value in jobs.items() if month_ago(day)},
    }


def new_york_fed(client):
    rates = client.get(NEW_YORK_FED).raise_for_status().json()["refRates"]
    return {"US_RATE": {date.fromisoformat(r["effectiveDate"]): r["percentRate"] for r in rates}}


def world_bank(client):
    found = {}
    wanted = {"GROWTH": "NY.GDP.MKTP.KD.ZG", "INFLATION": "FP.CPI.TOTL.ZG"}
    for kind, code in wanted.items():
        query = {"format": "json", "mrv": 20, "per_page": 100}
        _, rows = client.get(WORLD_BANK.format(code), params=query).raise_for_status().json()
        for row in rows:
            country = {"IND": "IN", "USA": "US"}[row["countryiso3code"]]
            if row["value"] is not None and (country, kind) != ("US", "INFLATION"):
                points = found.setdefault(f"{country}_{kind}", {})
                points[date(int(row["date"]), 1, 1)] = round(row["value"], 1)
    return found


SOURCES = {"bls": bls, "new_york_fed": new_york_fed, "world_bank": world_bank}
