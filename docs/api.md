# API

Base address on your own computer: `http://localhost:8000`. The server also describes itself at `/docs`. Each address may send 120 requests a minute, then gets 429.

## Routes

### `GET /health`

`{"ok": true}` when the server and its database work.

### `GET /v1/instruments`

Search by symbol or name. Returns up to 20.

| Query | Meaning |
|---|---|
| `q` | 1 to 40 characters |
| `segment` | Optional, repeatable. For example `nse_equity`, `us_equity`, `fund`, `bond` |

```json
[{"segment": "nse_equity", "symbol": "INFY", "name": "Infosys Limited",
  "isin": "INE009A01021", "ids": {"upstox": "NSE_EQ|INE009A01021"}, "expiry": null}]
```

`ids` has each price source's own id for the instrument.

### `GET /v1/filings`

| Query | Meaning |
|---|---|
| `isin` | Repeatable, up to 100. Indian companies |
| `symbol` | Repeatable, up to 30. US companies, read from the SEC when `SEC_CONTACT` is set |

`covered` names the companies whose documents are read. Each item in `filings` has a title, kind, date, link and the page it was found on. `precision` says if the date is a day, a month or a year. `backlog` is true for documents that were already there on the first read.

### `GET /v1/companies`

Companies whose own pages are read.

### `GET /v1/economy`

A year of daily series and the last 13 values of the others, each as `[date, value]` pairs, with the credits to show.

### `GET /v1/fred`

Live figures from FRED with the notice it asks for. Empty without `FRED_API_KEY`. Never stored or cached.

### `GET /v1/relay`

Passes on fund values from mfapi.in and yield tables from the US Treasury, because browsers can't reliably read them directly. `url` must match one of two fixed patterns. Anything else gets 400.

### `GET`, `PUT`, `DELETE /v1/sync`

Send the code as `Authorization: Bearer <26 characters>`.

| Call | Result |
|---|---|
| `GET` | `{"version": 5, "data": {...}}`, or 404 when nothing is saved |
| `PUT` with `{"version": 4, "data": {...}}` | `{"version": 5}`. Use version 0 for a new code |
| `PUT` based on an old version | 409 with the newer copy |
| `PUT` over 64,000 characters | 413 |
| `DELETE` | 204 |

## Database

| Table | Holds | Filled by |
|---|---|---|
| `instruments` | Symbol, name, ISIN, expiry and source ids | job `instruments` |
| `pages` | Company pages to read, last read time and last problem | job `filings`, from `pages.json` |
| `filings` | Document links, titles, first seen | job `filings` |
| `economy` | Official figures by series and day | job `economy` |
| `sync` | Hash of the code, version and list | the API. Removed by job `cleanup` after a year unused |
| `migrations` | Names of applied schema files | the server |

Row level security is on for every table and no public policy exists, so Supabase's automatic API exposes nothing.

To change the schema, add the next numbered file to `src/server/migrations/`. Never edit one that has been applied.

## Jobs

```sh
python -m stockisticated.jobs instruments economy filings cleanup
```

Name any of them, in any order. Run `instruments` daily. If a list can't be fetched, the old one stays.
