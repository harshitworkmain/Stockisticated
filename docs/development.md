# Development

## What you need

| For | Install |
|---|---|
| Web app and pages | Node 22 or newer |
| Server | Python 3.11 or newer, and Postgres or a Supabase project |
| Desktop app | Rust, plus the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) |
| Widgets | Node and `zip` |

## Run it on Windows

Run these from the top of the repository, in PowerShell. Put `DATABASE_URL` in `.env` first. [.env.example](../.env.example) explains each line.

Server, once:

```powershell
cd src\server
python -m venv .venv
.\.venv\Scripts\python -m pip install -e .
.\.venv\Scripts\python -m stockisticated.jobs instruments economy filings
```

Server, each time:

```powershell
cd src\server
.\.venv\Scripts\python -m uvicorn stockisticated.api:app --port 8000
```

Web app, in a second window. Run `npm ci` once and after each update, then open http://localhost:5173:

```powershell
cd src\app
npm ci
npm run dev
```

If the repository folder is moved or renamed, delete `src\server\.venv` and make it again. It remembers its old address.

## Run it on Linux

`docker compose up --build` starts everything at http://localhost:8080. To run the parts by hand:

```sh
cd src/server && uv sync && uv run uvicorn stockisticated.api:app --port 8000
cd src/app && npm ci && npm run dev
```

The desktop app, on either system: `npx tauri dev` in `src/app`.

## Tests

| Folder | Command |
|---|---|
| `src/core` | `node --test` |
| `src/engine` | `cargo test`, `cargo clippy --all-targets -- -D warnings`, `cargo fmt --check` |
| `src/server` | `uv run pytest`, `uv run ruff check`, `uv run ruff format --check` |
| `src/app` | `npm run build`, which also checks types |

The server tests write to the database in `DATABASE_URL`. Point it at an empty test database, never the real one:

```sh
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/stockisticated_test uv run pytest
```

The Build workflow runs all of these on each push to `main` or `data-layer` and on pull requests. It also builds the packages.

## Packages

| Package | Command | Result |
|---|---|---|
| Windows | `npx tauri build --bundles nsis` in `src/app`, on Windows | `src/app/src-tauri/target/release/bundle/nsis/` |
| Linux | `npx tauri build --bundles deb,rpm,appimage` in `src/app`, **on Ubuntu 22.04** | `src/app/src-tauri/target/release/bundle/` |
| Widgets | `sh scripts/pack-widgets.sh` | `build/` |

Linux packages built on a newer system need a newer C library, and then don't start on Ubuntu 22.04.

The server address is fixed when the app is built. Set `VITE_SERVER` before building to change it.

Keep finished installers in `installers/`. Git ignores it.

## Common changes

### Add a price source

1. Read its terms. It must allow this use, and be free. Record the answer in the [master context](MASTER_CONTEXT.md#6-data-sources), also when the answer is no.
2. Add the file in `src/core/src/sources/` and list it in `index.js` there.
3. Add the same in `src/engine/src/sources/`.
4. Add its id to the types in `src/core/src/index.d.ts`.
5. Save a sample reply in `src/engine/tests/samples/`, without any key in it, and test both sides against it.
6. If it takes a key, add a `Source` in `src/app/src/settings/Sources.tsx` and the widgets' settings.

### Add a company to Documents

Add its page to `src/server/stockisticated/pages.json` and run the `filings` job. The job obeys robots.txt. If the site refuses automated readers, leave the company out.

### Every December

Add next year's NSE and BSE holidays in `src/core/src/market.js` and `src/engine/src/market.rs`. US holidays are listed up to 2028.

### Release a version

Set the same number in `src/app/package.json`, `src/core/package.json`, `src/app/src-tauri/Cargo.toml`, `src/engine/Cargo.toml` and `src/server/pyproject.toml`, and update their lock files. Then update the [master context](MASTER_CONTEXT.md).

## Style

- Short code over clever code. Comment only where the reason isn't obvious.
- Words on screen are plain. They say what happened and what to do next.
- Update the master context in the same commit as the code.
