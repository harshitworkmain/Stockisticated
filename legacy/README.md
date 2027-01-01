# First version

This is GNOME Stocks Suite, the project Stockisticated grew from. It is kept as a base for a future GNOME extension. Nothing here is built, tested, deployed or used by the current apps.

| Path | Holds |
|---|---|
| `gnome-stocks@harshitworkmain/` | GNOME 45 to 47 extension |
| `gnome-stocks-widget/` | GTK desktop widget |
| `stocks-daemon/` | Flask API and background reader the two relied on |
| `screenshots/` | How it looked |
| `DESIGN.md` | Its design notes |
| `render.yaml`, `*.metainfo.xml`, `*.yml`, `scripts/` | Its old hosting and packaging files |

Before reusing any of it:

- It reads prices from Yahoo Finance, whose terms bar automated collection. The sources to use instead are in [the master context](../docs/MASTER_CONTEXT.md#6-data-sources).
- GNOME 48 and later aren't listed in its metadata.
- Two GitHub workflows that served it, `keep-alive.yml` and `release.yml`, were left out. They are in the tag `first-version`.

The readme it had is in [README-v1.md](README-v1.md). Its commands still work from inside this folder, except the two workflows.
