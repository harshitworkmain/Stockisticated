# Stockisticated

See what changed in the shares you follow, and whether the move is unusual for that company.

Stockisticated runs as a desktop app on Windows and Linux, a web app, a GNOME extension and a KDE widget. It covers Indian and US shares, indices, funds, F&O, bonds, commodities, currencies and crypto. Most prices need no account. US shares and faster Indian prices use your own free key.

It explains moves. It doesn't tell anyone to buy, sell or hold.

![Today page in the light theme](assets/images/today-light.png)

![Markets page in the dark theme](assets/images/markets-dark.png)

## Folders

| Folder | Holds |
|---|---|
| `src/app/` | React interface for desktop and web. The desktop shell is in `src/app/src-tauri/` |
| `src/widgets/` | GNOME extension and KDE widget |
| `src/core/` | Price rules in JavaScript, shared by the web app and both widgets |
| `src/engine/` | The same rules in Rust, for the desktop app |
| `src/server/` | API, scheduled jobs and database schema |
| `assets/` | Logo, app icons, font and screenshots |
| `docs/` | [Documentation](docs/README.md) |
| `scripts/` | Packs the widgets |
| `legacy/` | The first version, GNOME Stocks Suite, kept for reference |

## Run it

With Docker, this starts the web app, server and database. Open http://localhost:8080 afterwards.

```sh
docker compose up --build
```

[Development](docs/development.md) has the steps without Docker, for the desktop app and for the widgets. Keys are optional. Copy `.env.example` to `.env` and fill in the ones you have.

## Documentation

| | |
|---|---|
| [User guide](docs/user-guide.md) | Install, read the pages, add keys, share a list |
| [Architecture](docs/architecture.md) | Parts, data flow and code map |
| [API](docs/api.md) | Server routes, database and jobs |
| [Development](docs/development.md) | Run, test, extend and package |
| [Deployment](docs/deployment.md) | Docker, Supabase and what hosting needs |
| [Security and privacy](docs/security.md) | Where keys and lists are kept |
| [Machine learning](docs/machine-learning.md), [AI](docs/ai.md) | Plans. Neither is built yet |
| [Guardrails](docs/guardrails.md) | Limits the product keeps |

## Licence

[GPL-3.0-or-later](LICENSE). Prices belong to their providers, whose own terms apply.
