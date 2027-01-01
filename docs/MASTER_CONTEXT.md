# Stockisticated: master context

The single reference for what this project is, what is built, what was measured and what is planned. Update it in the same change as the code. Mark results as **measured** only when someone ran them, with the date.

Last updated: 2027-01-01

## 1. Product

Stockisticated shows people what changed at the companies they follow and why it stands out. It compares each move with that company's own usual day, marks old prices clearly, and links to the company's own documents.

| Question | Answer |
|---|---|
| Problem | Price apps show a number and a colour. They rarely say if a move is unusual, how old the price is, or where to read more. |
| For | People who follow Indian shares first, then US shares and other major markets |
| Not | A broker, a trading tool, or a source of buy, sell or hold advice |
| Cost | Free and open source, no paid plan. Licence GPL-3.0-or-later |
| Markets | India first, then the US. Later the UK, Germany, France, Italy, China, Russia and others, where data terms allow |
| Assets | Indian and US shares, Indian indices, F&O, bonds, commodity futures and mutual funds. World indices, oil, currencies, gold, crypto, US and euro government bond yields, official economic figures for India and the US |

## 2. Status

| Part | State |
|---|---|
| Price engine (Rust) | Built and tested |
| Desktop app for Windows and Linux | Built. Run on five Linux systems. Accepted by the owner on Windows 11 |
| Web app | Built and tested in Chrome |
| GNOME extension | Built. Run on GNOME 46, 48 and 49 |
| KDE widget | Built. Run on Plasma 6 |
| Backend and database | Built and tested. Runs on the owner's PC with a real Supabase database |
| Machine learning, language model, document search (RAG) | Not started. Research comes first, now that the rest is accepted |
| Hosting the server (AWS) | Not started. Last step |
| Store releases | Not started |

## 3. Features

| Feature | App | Web | GNOME | KDE |
|---|---|---|---|---|
| Watchlist with prices and daily change | yes | yes | yes | yes |
| Markets page: India, sectors, world, commodities, currencies, crypto, bond yields | yes | yes | no | no |
| Markets findings in plain words, with comparison charts | yes | yes | no | no |
| Economy: growth, inflation, jobs and interest rate | yes | yes | no | no |
| Search filters by kind | yes | yes | no | no |
| Prices without any key | yes | yes | yes | yes |
| Several panel prices, taking turns | n/a | n/a | yes | yes |
| Live, latest, closed, old and unknown price marks | yes | yes | yes | yes |
| Move compared with a usual day | yes | yes | no | no |
| Plain-language reasons a day stands out | yes | yes | no | no |
| Price chart, 1 day to 1 year | yes | yes | no | no |
| Company documents by date and kind, with search and links to official filings | yes | yes | no | no |
| Light and dark themes, and how much moves | yes | yes | desktop's own | desktop's own |
| Live prices with own Upstox token | yes | yes | yes | yes |
| Live prices with own Angel One login | yes | no | no | no |
| US shares with own Alpaca key | yes | yes | yes | yes |
| Keys loaded from a `.env` file | yes | yes | no | no |
| Faster crypto with own CoinGecko key | yes | yes | yes | yes |
| Shared watchlist by code, no account, changes go both ways | yes | yes | yes | yes |
| Alerts, once a day per company | yes | no | no | no |
| Tray popup and desktop widget, opened from the header or tray | yes | no | n/a | n/a |
| Start with the computer, off by default | yes | no | n/a | n/a |

### Price marks

| Mark | Means |
|---|---|
| Live | Read in the last few polls, and the trade is recent |
| Latest | The newest value from a source that has no fixed hours or publishes once a day |
| Closed | The official close of the last session |
| Old | Older than it should be, shown with its time |
| Unknown | The source gave no time |

### Signals

Fixed rules, no model. They describe and never advise. At least 30 past days are needed.

| Signal | Rule |
|---|---|
| Usual day | Median absolute daily move over the last 60 trading days |
| Unusual move | Today's move is 2 or more times the usual day |
| Year high or low | Price beyond the highest or lowest of the past year |
| Gap | Open differs from last close by 1% and by 1.5 usual days |
| Volume | After close, 2 or more times the 20-day median |
| Streak | 5 or more days in the same direction |

### Markets findings

Fixed rules in `src/core/src/insights.js`. Each says what moved, what that usually means, and its limits.

| Finding | Rule |
|---|---|
| World, sectors, currencies, crypto | How many rose or fell, with the largest move |
| Company sizes | Smallcap 100 against Nifty 50 over three months |
| Expected swings | India VIX as a likely move over 30 days, and how often it was lower in the past year |
| Oil, gold | Change over three months, gold also against the Nifty 50 over a year |
| Borrowing, economy | Short against long yields, overnight rate against inflation, job growth |
| Moves with the Nifty 50 | Correlation of weekly changes over a year. Under 0.3 no clear link, under 0.6 loose, above that close |
| Place in the year | Where the price sits between the year's low and high |

### Design

Chosen by the owner on 2027-01-01: painted shop signs in the "sweet shop" colours.

| Part | Choice |
|---|---|
| Type | Baloo 2, bundled |
| Light | White with yellow, pink, blue, green, orange and lilac blocks |
| Dark | Deep green, the same blocks |
| Rise and fall | Green and red, always with a sign |
| Motion | Lively, calm or none. Titles drop in, changed digits roll, bars slide to their new place. The computer's reduced-motion setting turns it off |

The motion is our own code. No snippet was copied from the sites used for ideas.

## 4. Architecture

```
 Desktop app (Tauri + React)      Web app (React)     GNOME extension    KDE widget
   |  src/engine (Rust)             |  src/core (JS)     |  src/core (JS)   |  src/core (JS)
   |                                |                    |                  |
   +--- prices, with the user's own key, straight from the device ---------+
   |        Upstox | Angel One | Alpaca | CoinGecko | CoinPaprika | MetalCharts
   |        Frankfurter | mfapi.in | US Treasury | ECB
   |
   +--- search, documents, economy, sync, relay ---------> src/server (FastAPI) ---> Postgres
                                                             ^
                                          jobs: instrument lists, economy, company pages
```

| Folder | Holds | Lines |
|---|---|---|
| `src/engine/` | Rust price engine: sources, market hours, freshness, instrument lists | 2,862 |
| `src/core/` | The same rules in plain JavaScript for web, GNOME and KDE | 1,602 |
| `src/app/src/` | React interface shared by desktop and web | 2,706 |
| `src/app/src-tauri/` | Desktop shell: windows, tray, alerts, keyring, SQLite | 1,024 |
| `src/server/` | API, jobs and database schema | 951 |
| `src/widgets/` | GNOME extension and KDE widget | 805 |
| `assets/` | Logo, app icons, font, screenshots | |
| `docs/` | This file and the pages it lists in [README.md](README.md) | |
| `scripts/` | Packs the widgets | |
| `legacy/` | The first version, for reference only | |

Lines measured 2027-01-01, tests excluded for the engine, core and server. [architecture.md](architecture.md) has the code map and diagrams.

Local files that git ignores, in the same folder: `.env` with the keys, and `installers/` with finished packages.

`legacy/` holds GNOME Stocks Suite: a GNOME 45 to 47 extension, a GTK widget and a Flask server. The owner wants it kept as the base for a new extension for the GNOME store, to be written from scratch after the machine learning and AI work. It isn't built, tested or deployed. The tag `first-version` marks the last commit where it was the whole project. The older tag `v1.0.0` has an earlier state of its extension. Left out of `legacy/`: two GitHub workflows, `keep-alive.yml` and `release.yml`.

### Rules the design follows

1. Prices go from the source to the user's device. Our server never sees keys and never stores prices. One exception: the web app reads mutual fund values and US Treasury yields through `/v1/relay`, because browsers are not reliably allowed to read them directly. Both are public and need no key.
2. A price always carries its source and its time. An old price is never shown as live.
3. An error is kept apart from the last good price, so a failure doesn't erase what was known.
4. One source of truth per rule. The interface doesn't recompute what the engine or core decides.
5. The server does only what a device can't do well.
6. Every client, on Windows and Linux, uses one server with one database. Nothing but the server connects to the database.

### What each client uses the server for

| | Desktop app | Web app | GNOME | KDE |
|---|---|---|---|---|
| Shared watchlist, read and write | yes | yes | yes | yes |
| Instrument search | on the device | yes | yes | yes |
| Company documents | yes | yes | no | no |
| Economic figures | yes | yes | no | no |
| Passing on fund values and Treasury yields | no | yes | no | no |

The desktop app searches its own copy of the lists, so it works without the server.

A widget remembers the list as it last left the server. If its own list differs, it sends it. If another device saved first, that device's list wins. The app merges the two instead.

## 5. Decisions

| Decision | Reason |
|---|---|
| Tauri with React | One interface for Windows, Linux and web, with small installers |
| Separate GNOME extension and KDE widget | Those desktops need native code for the panel |
| Ubuntu 22.04 and older GNOME get the app and tray popup | GNOME 45 changed how extensions load, so older versions would need a second one |
| Users bring their own keys | None of the free stock price services we checked lets a public app show prices from our key |
| GPL-3.0-or-later | Confirmed by the owner on 2027-01-01. The first version's readme said MIT |
| One repository folder with `src`, `assets` and `docs` | The owner asked for it on 2027-01-01. The app runs from the repository itself |
| First version kept in `legacy/` | Base for a future GNOME store extension |
| Linux app asks for X11 first, then Wayland | Wayland doesn't let an app place its windows, so the popup opened in the wrong corner |
| Our own copy of the font, with overlapping shapes joined | WebKit on Linux drew small marks where they overlap |
| Sync by random code | No accounts, passwords or email addresses to protect |
| Postgres on the server, SQLite on the device | Supabase runs Postgres; the app works offline |
| No buy, sell or hold | The product is for understanding. In India such calls need SEBI registration |

## 6. Data sources

### No account needed

| Source | Gives | Read every |
|---|---|---|
| Upstox public market data | Indian shares, indices, F&O, bonds and MCX commodities by the minute, ten world indices, Brent, WTI, USD/INR, daily history | 60 s |
| CoinPaprika | Crypto in rupees. Personal, non-commercial use, 20,000 calls a month, credit link shown | 15 min |
| Frankfurter | Ten currencies in rupees, gold and silver in dollars, one rate a day. Gold's change and history come from it | 1 h |
| mfapi.in | Indian mutual fund values, one a day | 1 h |
| US Treasury | US government bond yields, one a day | 1 h |
| European Central Bank | Euro area government bond yields, one a day | 1 h |
| MetalCharts | Gold in dollars an ounce, credit shown | 2 min |
| SEC EDGAR | US company filings. Needs a contact address in `SEC_CONTACT` | 30 min |
| Upstox instrument files, mfapi.in list | Names and ids | daily |
| US Bureau of Labor Statistics | US inflation, unemployment and jobs, monthly. 25 requests a day without a key | server job |
| New York Fed | US overnight rate, daily | server job |
| World Bank | Growth for India and the US, inflation for India, yearly. CC BY 4.0 | server job |
| FRED | Yield gap, industrial output, retail sales, money supply, homes started, jobless claims. Needs our own free key on the server | each time the Markets page opens |
| Nasdaq Trader symbol files | Names of US shares and funds | daily |
| Company investor pages | Links to reports and results | server job |

### With the user's own key

| Source | Gives | Read every | State |
|---|---|---|---|
| Upstox quotes | Live NSE and BSE, better for long lists | 30 s | built |
| Angel One SmartAPI | Live NSE and BSE, sign in daily | 30 s | built, desktop only |
| CoinGecko Demo | Crypto in rupees. 10,000 calls a month, 100 a minute, credit shown | 5 min | built |
| Alpaca | US shares and funds. Live trades from IEX only, all exchanges after 15 minutes. 200 calls a minute | 60 s | built |
| Finnhub, Twelve Data, Alpha Vantage | US and world shares | | not built |

### Checked and not used

| Source | Why |
|---|---|
| Yahoo Finance, NSE website | Terms bar automated collection |
| Coinbase, Kraken, CoinDCX | Terms don't allow this use |
| Binance | No usage terms found for its public data |
| Stooq | Now needs a key |
| Dhan | Data costs Rs 499 a month plus tax |
| Upstox currency futures | No data came back |

After a lost connection every client tries again in 30 seconds.

### Limits found

| Finding | Effect |
|---|---|
| Upstox staff [say](https://community.upstox.com/t/critical-security-bug-v3-historical-intraday-data-not-protected/14072) its history and minute data need no token, but this could change | A user token remains supported |
| Upstox allows 500 calls a minute and 2,000 in 30 minutes, one instrument each | About 66 instruments without a token |
| mfapi.in values can lag. The newest on 2026-12-31 was from 2026-12-24 | The date is shown, and the value is marked old |
| mfapi.in sometimes takes up to 30 s | Every source shows its prices as they arrive |
| NSE's website is off limits | Documents come from company sites instead, with a link for people to open NSE's page |
| Upstox's keyed quotes leave the previous close of indices empty | Taken from its daily prices |
| Upstox repeats the last close on foreign holidays | Such days are dropped |
| Infosys, TCS and ITC sites refuse automated readers (403 or 406) | Not covered. We don't work around blocks |
| CoinGecko accepts a wrong key without an error | The app can't confirm a key is right |
| Angel One sessions end every night | The key and client code are remembered, so the next sign-in needs only the PIN and a six-digit code. Until then the free source takes over |
| Upstox's network can repeat an old reply for most of a day, so the last session can be missing after midnight | The clients ask again with a different date range, and never go back to an earlier day |
| NSE and BSE holidays are a fixed list for 2027, and US ones for 2027 and 2028 | Update every December |
| The US Treasury has no table for a new year until its first trading day | A missing table counts as empty |
| FRED's [terms](https://fred.stlouisfed.org/legal/terms/) bar storing or caching its content, and commercial use without consent | Read live, never saved. Used for research and demonstration by the owner's choice. Get consent or remove it before a commercial release |
| Alpaca's free live price is from one exchange, so it can differ a little from the whole market's | The day's high, low, volume and close come from all exchanges |

Planned document sources: US EDGAR and France's info-financiere are open. UK reuse is allowed, automated access still to be confirmed. The EU portal is due by July 2027. No source is cleared for China. Russia is on hold because MOEX is under US sanctions.

## 7. Backend

FastAPI with Postgres. 120 requests a minute per address.

| Route | Does |
|---|---|
| `GET /health` | Checks the server and database |
| `GET /v1/instruments?q=&segment=` | Search by symbol or name, 20 results, optionally only some kinds |
| `GET /v1/relay?url=` | Fund values and Treasury yields for the web app. Only two fixed address patterns pass |
| `GET /v1/economy` | A year of daily series and the last 13 values of the others, with credits |
| `GET /v1/fred` | Live FRED figures with the notice it asks for. Empty without a key |
| `GET /v1/filings?isin=&symbol=` | Documents with date and kind, and which companies are covered. `symbol` reads US filings from the SEC |
| `GET /v1/companies` | Companies whose pages are read |
| `GET /v1/sync` | Reads the watchlist saved under a code |
| `PUT /v1/sync` | Saves it. A version mismatch returns 409 with the newer copy |
| `DELETE /v1/sync` | Deletes it |

| Table | Holds |
|---|---|
| `instruments` | Symbol, name, ISIN, expiry and source ids. Replaced whole by a job |
| `pages` | Company pages to read, last read time, last problem |
| `filings` | Document links, title, first seen, and if it was there on the first read |
| `economy` | Series id, day, value, when it was read |
| `sync` | SHA-256 of the code, version, watchlist. Deleted after a year unused |
| `migrations` | Applied schema files |

Jobs: `python -m stockisticated.jobs instruments economy filings cleanup`, any of them in any order. The page reader obeys robots.txt and waits 2 seconds between companies.

## 8. Security and privacy

| Data | Where it is kept |
|---|---|
| Keys, desktop app | System keyring |
| Keys, GNOME | System keyring |
| Keys, web | The browser's local storage. The app says so |
| Keys, KDE | Plain text in the widget's settings file. The widget says so |
| Angel One key and client code | System keyring, until "Forget this account" or "Disconnect" |
| Angel One PIN | Never saved |
| `.env` file | The repository folder, ignored by git and Docker. The server reads only `DATABASE_URL`, `FRED_API_KEY` and `SEC_CONTACT` from it. The app reads the price keys when asked, on the device |
| Watchlist | On the device, and on the server only if sync is on |
| Sync code | On the device. The server keeps only its hash |

Row security is on for every table, so Supabase's public API exposes nothing. The local database password in `compose.yaml` is for development only.

## 9. Results

### Tests (measured 2027-01-01)

| Suite | Result |
|---|---|
| Engine, `cargo test` | 28 passed |
| Shared rules, `node --test` | 20 passed |
| Server, `pytest` with real Postgres | 14 passed |
| Clippy, rustfmt, ruff, TypeScript | clean |

### Where it ran (measured 2026-12-29 and 2026-12-30)

| System | What ran | Result |
|---|---|---|
| Ubuntu 24.04 | `.deb`, with automated clicks | search, chart, saved key, sync, widget and popup windows work |
| Ubuntu 22.04, Debian 12, Debian 13 | `.deb` | installs, opens, real prices |
| Fedora 43 | `.rpm` | installs, opens, real prices |
| GNOME 46, 48, 49 | extension | loads, prices, settings, turns off and on |
| Plasma 6 on Fedora 43 | widget | window and panel show prices |
| Chrome | web app, desktop and phone width | works |
| Docker Compose | database, server, jobs, web | starts, healthy |

Linux systems ran in containers with a virtual screen, not on physical machines.

All 37 items on the Markets page, plus a fund, a coin, a copper future, a gold bond and Reliance, returned real prices on 2026-12-31. Runs of version 0.2.0 are in the next table.

| Version 0.2.0 on | Result, 2026-12-31 |
|---|---|
| Ubuntu 24.04, `.deb`, automated clicks | Markets, search filters, one-day chart, fund page, key saving, sync, windows work |
| Chrome, desktop and phone width | works |
| GNOME 46 and 48 | loads, prices from every source, prices take turns, turns off and on |
| Plasma 6 | window and panel show prices from every source |
| Docker Compose | starts, healthy, loads 92,138 instruments |
| Windows 11 | 0.1.0 opened with blank pages. 0.2.0 shows its Settings page, confirmed by the owner |

| Version 0.3.0 on | Result, 2027-01-01 |
|---|---|
| Chrome | `.env` file, economy figures and bond yields work. US shares checked with made-up replies in Alpaca's format |
| GNOME 46 | takes the shared list, and a change made in it reached the server |
| Plasma 6 | the same |
| Ubuntu 24.04, `.deb`, automated clicks | search with US shares, `.env` file, economy figures, chart, sync and windows work. Alpaca's own server refused a wrong key and the app said so |

| Version 0.3.1 on | Result, 2027-01-01 |
|---|---|
| Windows 11, by the owner | Server on a real Supabase database, web app, desktop app, sync, popup and widget work. Upstox, Alpaca, CoinGecko and FRED connected with real keys |

| Version 0.4.0 on | Result, 2027-01-01 |
|---|---|
| Chrome, desktop and phone width, light and dark | Today, Markets, Documents and Settings show real data |
| Ubuntu 24.04, automated clicks | Header buttons open popup and widget, the widget comes back where it was, closing the window keeps the tray running, a second start shows it again, start at sign-in turns on and off |
| Ubuntu 22.04, `.deb` | installs, opens, real prices |
| GNOME on Fedora 43, Plasma 6 | loads, real prices, gold's daily change |
| Installer under Wine | upgrades 0.3.1 in its own folder |

| Version 0.4.1 on | Result, 2027-01-01 |
|---|---|
| Ubuntu 22.04, GNOME 42, `.deb` on a clean system | Installs, opens from the menu, real prices. Popup opens at the right and closes when another window is clicked. Widget opens. Closing the window keeps the app running, and starting it again brings the window back. Tray icon and its menu show |
| Ubuntu 24.04, GNOME 46, `.deb` | the same |
| Debian 12, GNOME 43, `.deb` | the same, except that Debian's GNOME shows no tray icons |
| Debian 13, GNOME 48, `.deb` | the same as Debian 12 |
| Fedora 43, GNOME 49, `.rpm` | the same. Fedora's GNOME shows no tray icons either |
| GNOME extension on GNOME 49 | loads, real prices, settings open, turns off and on |
| KDE widget on Plasma 6, Fedora 43 | window and panel show real prices |
| Web app in Chrome on Linux | Today and Markets show real data in light and dark |
| Clean copy of the reorganised repository | All tests pass, the web app and widgets build, and both Docker images build |

These desktops are the systems' own, run in containers with a virtual screen.

### Numbers (measured)

| Item | Value |
|---|---|
| Instruments loaded (2027-01-01) | 103,433: 58,852 contracts, 14,089 bonds, 9,531 funds, 8,945 Indian and 11,798 US listings, 218 indices |
| Upstox and Angel One ids that agree (2026-12-30) | all 72,771 shares and contracts |
| Change made elsewhere reaches the open app | 58 s |
| Windows installer, 0.4.1 | 5.16 MiB |
| `.deb` / `.rpm` | 7.94 / 7.95 MiB |
| AppImage | 82.26 MiB |
| Oldest supported Linux C library | glibc 2.34 |

### Bugs found by running it

| Bug | Fix |
|---|---|
| A failed read waited up to 15 minutes before trying again | Retry after 30 s in every client |
| Indian prices never loaded in KDE because Qt rejected one line of JavaScript, and it was reported as a network failure | Rewrote the line. Only real network failures say "can't reach" |
| Index levels were shown with a rupee sign | Indices show points |
| Packages built on Ubuntu 24.04 needed too new a C library | Linux packages are built on Ubuntu 22.04 |
| Every page was blank in the Windows app. Its windows opened before the saved data was ready, and Windows runs a page's first calls while later windows are still being made | Windows are created after the data is ready, and a failed read now shows a message |
| After an Angel One session ended, Indian prices stopped until the next sign-in | The free source takes over at once |
| Just after midnight, prices fell back to the day before | See the Upstox limit in section 6 |
| US bond yields failed on 1 January because the new year's table doesn't exist yet | A missing table counts as empty |
| One slow source held back all prices | Each source shows its prices as they arrive |

### Not tested

- Version 0.4.0 on Windows with automated clicks. The owner tried it there and accepted it
- SEC filings against the real service. Checked with made-up replies in its format
- A real Angel One account
- The AppImage
- Alert notifications on a real desktop, and anything on a physical Linux computer
- GNOME extension on GNOME 45, 47 and 50
- Load on the server

## 10. Run it

| Part | Command |
|---|---|
| Web app, backend and database | `docker compose up --build`, then open http://localhost:8080 |
| By hand, on Windows or Linux | [development.md](development.md) |
| Desktop app from source | `npm ci` then `npx tauri dev`, in `src/app/` |
| Installers | `npx tauri build`, in `src/app/`, or the Build workflow on GitHub |
| Widgets | `sh scripts/pack-widgets.sh` |
| GNOME | `gnome-extensions install --force build/stockisticated-gnome.zip`, log out and in, then enable it |
| KDE | `kpackagetool6 -t Plasma/Applet -i build/stockisticated-kde.plasmoid` |

| Setting | Used by | Default |
|---|---|---|
| `DATABASE_URL` | server, from the environment or `.env` | local Postgres, database `stockisticated` |
| `FRED_API_KEY` | server, from the environment or `.env` | none, FRED figures stay hidden |
| `SEC_CONTACT` | server, from the environment or `.env` | none, US shares only link to the SEC |
| `UPSTOX_TOKEN`, `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY`, `COINGECKO_KEY` | app and web, through Settings, Add keys from a file | none |
| `ALLOWED_ORIGINS` | server | local web and app addresses |
| `VITE_SERVER` | app and web, at build time | `http://localhost:8000` |

## 11. Known gaps

- Where GNOME shows no tray icons, such as Debian and Fedora, the app keeps running unseen after its window is closed. Starting it again brings the window back.
- The server trusts the connecting address for its limit. Behind a load balancer it needs the forwarded address set up.
- Two Indian companies are read for documents. The others link to their official filings.
- F&O contracts can be found and priced, but have no detail such as open interest. 
- Reuse terms of the Nasdaq Trader symbol files weren't found. Settle this before hosting.
- Alpaca's terms for showing its data weren't fully read. Each person uses their own key.
- Documents are links. Their text isn't read yet.
- The Windows and Linux packages aren't signed and there is no automatic update.

## 12. Next

| Step | Contents |
|---|---|
| 1 | Research the problems fintech companies face, including Y Combinator's requests, then choose what to build |
| 2 | Prediction models: features, model families, comparisons on public datasets, tested against the fixed rules in section 3. Document search over files and web pages, going back as far as data exists, with citations |
| 3 | F&O detail, more companies, then US and French documents |
| 4 | Hosting, signing, updates and store releases |

Nothing in step 1 or 2 is chosen. FinBERT and TimesFM 3.0 were ruled out because their licences are non-commercial.

## 13. Change log

| Date | Change |
|---|---|
| 2026-12-29 | Old planning documents removed. Price engine added with Upstox and Angel One, then crypto, gold and market holidays |
| 2026-12-30 | Shared rules, desktop and web app, GNOME and KDE widgets, backend, database, Compose file and build workflow added. This file started |
| 2026-12-31 | Version 0.2.0. Six sources that need no account, Markets page, search filters, one-day chart, panel prices that take turns, web relay |
| 2027-01-01 | Version 0.2.1. Shorter Angel One sign-in, checked against a stand-in server, and correct Indian prices after midnight |
| 2027-01-01 | Version 0.3.0. US shares through Alpaca, official economic figures, keys from a `.env` file, widgets that share the list both ways |
| 2027-01-01 | Version 0.3.1. FRED figures, read live with the server's key and never saved |
| 2027-01-01 | Version 0.4.0, after the owner's first review. New look in light and dark with motion, Documents page, Markets findings and charts, sectors and silver, popup and widget from the header |
| 2027-01-01 | Version 0.4.1. Repository reorganised into `src`, `assets`, `docs` and `legacy`. Price sources split by provider, desktop shell and settings split into parts. Full documentation and a licence file added. On Linux, the popup opens in the right place and letters draw cleanly |
| 2027-01-01 | Repository renamed to Stockisticated. All work goes straight to `main`. 0.4.1 checked on five Linux systems |
