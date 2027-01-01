# Architecture

## Parts

```mermaid
flowchart TB
  subgraph device[On the person's device]
    desktop[Desktop app<br/>Tauri + React]
    web[Web app<br/>React]
    gnome[GNOME extension]
    kde[KDE widget]
    engine[src/engine<br/>price rules in Rust]
    core[src/core<br/>price rules in JavaScript]
    desktop --> engine
    web --> core
    gnome --> core
    kde --> core
  end
  sources[(Price sources)]
  server[src/server<br/>FastAPI]
  db[(Postgres)]
  jobs[Scheduled jobs]
  public[(Exchange lists, statistics offices,<br/>company pages)]
  engine --> sources
  core --> sources
  desktop & web & gnome & kde -->|search, documents, economy, sync| server
  server --> db
  jobs --> db
  jobs --> public
```

Prices go straight from a source to the device, with the person's own key where one is needed. The server never sees a key and never stores a price.

## Code map

| Path | Holds |
|---|---|
| `src/app/src/screens/` | One file per page |
| `src/app/src/settings/` | One file per section of Settings |
| `src/app/src/parts/` | Pieces shared by pages: charts, bars, search, document lists |
| `src/app/src/data/` | Everything that loads or saves. `backend.ts` is the contract that `desktop.ts` and `web.ts` both meet |
| `src/app/src-tauri/src/` | Desktop shell: `hub` reads prices, `store` is SQLite, `secrets` is the keyring, and `windows`, `tray`, `alerts` and `commands` |
| `src/core/src/` | JavaScript rules. `sources/` has a file per provider |
| `src/engine/src/` | The same rules in Rust. `sources/` has a file per provider |
| `src/server/stockisticated/` | API in `api.py`, jobs in `jobs.py`, one file per outside source |
| `src/server/migrations/` | Database changes, applied in order when the server or a job starts |
| `src/widgets/` | GNOME extension and KDE widget |
| `assets/` | Logo, app icons, font and screenshots |
| `legacy/` | The first version, kept for reference. Nothing uses it |

## How a price reaches the screen

```mermaid
sequenceDiagram
  participant UI as Page
  participant B as Backend (desktop or web)
  participant R as Rules (engine or core)
  participant S as Price source
  UI->>B: these instruments are on screen
  B->>R: read what is due
  R->>R: pick a source for each, given the keys
  R->>S: one request per batch
  S-->>R: reply
  R->>R: turn it into a quote with its source and time
  R-->>B: quote or error, and how fresh it is
  B-->>UI: update as each source answers
  UI->>UI: compare with the past year and say what stands out
```

Three details matter here:

- A source that fails is tried again after 30 seconds. Its last good price stays, marked with its age.
- A slow source doesn't hold back the others.
- History is read once per instrument and compared on the device.

## How a list is shared

```mermaid
sequenceDiagram
  participant A as Device A
  participant S as Server
  participant B as Device B
  A->>S: save list, based on version 4
  S-->>A: saved as version 5
  B->>S: save list, based on version 4
  S-->>B: 409, here is version 5
  B->>B: app merges both lists, a widget takes the newer one
  B->>S: save merged list, based on version 5
```

The server stores a hash of the code, never the code.

## Two copies of the price rules

The rules exist in Rust and in JavaScript because GNOME and KDE widgets run JavaScript, while the desktop app reads prices in the background without a page. Both sides read the same sample replies in `src/engine/tests/samples/`, so a change to one that isn't made to the other fails a test for the sources those samples cover. Change both in the same commit.

| Rule | JavaScript | Rust |
|---|---|---|
| Market hours and freshness | `market.js` | `market.rs`, `quote.rs` |
| Reading a source | `sources/` | `sources/` |
| What stands out, Markets findings, number formats | `signals.js`, `insights.js`, `format.js` | none. The desktop app's pages use the JavaScript ones |

## Design rules

1. A price always carries its source and time. An old price is never shown as live.
2. An error is kept apart from the last good price.
3. One place decides each rule. Pages show results and don't work them out again.
4. The server does only what a device can't do well.
5. Every client uses the same server and database. Only the server and its jobs connect to the database.

The reasons behind the larger choices are in the [master context](MASTER_CONTEXT.md#5-decisions).
