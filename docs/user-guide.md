# User guide

Stockisticated shows what changed in the things you follow and whether the move is unusual for each of them. It explains. It never tells you to buy, sell or hold.

## Choose a version

| You use | Get |
|---|---|
| Windows | Desktop app, `Stockisticated_<version>_x64-setup.exe` |
| Ubuntu 22.04 or newer, Debian 12 or newer | Desktop app, `.deb` |
| Fedora | Desktop app, `.rpm` |
| Another Linux | Desktop app, `.AppImage` |
| GNOME 45 to 50 | GNOME extension, alone or with the desktop app |
| KDE Plasma 6 | KDE widget, alone or with the desktop app |
| Any computer | Web app |

There is no public download yet. [Development](development.md#packages) shows how to build each one.

### Install

On Windows, run the setup file. It isn't signed yet, so Windows may warn that it doesn't know the publisher.

On Ubuntu and Debian:

```sh
sudo apt install ./Stockisticated_<version>_amd64.deb
```

On Fedora:

```sh
sudo dnf install ./Stockisticated-<version>-1.x86_64.rpm
```

GNOME extension. Log out and in after the first command, then run the second:

```sh
gnome-extensions install --force stockisticated-gnome.zip
gnome-extensions enable stockisticated@harshitworkmain
```

KDE widget. Afterwards, right-click the desktop or panel and add it from the widget list:

```sh
kpackagetool6 -t Plasma/Applet -i stockisticated-kde.plasmoid
```

### What needs the server

| Works alone in the desktop app | Needs the Stockisticated server |
|---|---|
| Prices, charts, search, findings, alerts | Company documents, economic figures, sync |

The web app and the widgets also use the server for search. Until it is hosted, the server runs on your own computer. See [Development](development.md#run-it-on-windows).

## Pages

### Today

The headline says how many things on your list did something unusual. Each of them gets a card with the reasons. Everything else is listed under "An ordinary day".

The bar beside each name compares the move with that company's own usual day. The shaded middle is a usual day. A mark outside it is a bigger move than usual.

"Can't compare yet" means there are fewer than 30 past days, or the price hasn't arrived.

### Watchlist

Every item with its price, change, usual-day bar and the time the price is from. Use the arrow to move an item up and the cross to remove it. Click a name to open its page.

### Markets

| Tab | Shows |
|---|---|
| Overview | Findings in plain words, and how far each market has moved over a day, month, three months or year |
| Share markets | Indian indices, sectors and company sizes, and world indices |
| Money and commodities | Currencies, gold, silver, oil and crypto |
| Bonds | US and euro area government bond yields |
| Economy | Growth, inflation, jobs and interest rates for India and the US |

### Documents

Reports, results and other papers from the companies on your list, newest first. Filter by kind, or search the titles. A link opens the document on the company's or regulator's own site. Companies we can't read link to their official filings page instead.

### Company page

Open any item to see its chart from one day to one year, what stands out, today's figures, its range and its documents.

### Search

Type a name or symbol at the top. Narrow the results with the filters: stocks, funds, crypto, commodities, F&O, bonds and currencies.

## Reading a price

| Mark | Means |
|---|---|
| Live | Just read, and the trade is recent |
| Latest | The newest value from a source that publishes once a day or has no fixed hours |
| Market closed | The official close of the last session |
| Old | Older than it should be. The time beside it says how old |
| Time unknown | The source gave no time |

## What counts as unusual

| Reason | Rule |
|---|---|
| Big move | At least twice its usual day. A usual day is the middle value of its daily moves over the last 60 trading days |
| Year high or low | Beyond the highest or lowest price of the past year |
| Gap | Opened at least 1% away from the last close, and at least 1.5 usual days away |
| Volume | At least twice the usual trading volume, checked after the market closes |
| Streak | Five or more days in the same direction |

These rules describe the past. They don't predict what happens next.

## Keys

Everything works without a key. A key adds speed or coverage.

| Source | Adds | Where to get it |
|---|---|---|
| Upstox | Indian prices twice a minute, better for long lists | [Developer apps](https://account.upstox.com/developer/apps), create an Analytics Token. It can't place orders |
| Alpaca | US shares | [Alpaca](https://app.alpaca.markets), open a free paper trading account and generate API keys |
| CoinGecko | Crypto every 5 minutes instead of 15 | [Developer dashboard](https://www.coingecko.com/en/developers/dashboard), create a Demo key |
| Angel One | Indian prices from your broker account. Desktop app only, and you sign in every day | [SmartAPI](https://smartapi.angelone.in) |

To add one, open **Settings**, find the source, choose **Connect** and paste the key.

To add several at once, put them in a `.env` file and choose **Settings, Add keys from a file**. The file is read on your computer and isn't uploaded. [.env.example](../.env.example) lists the names.

## Share a list between devices

1. In the app, open **Settings, Sync** and choose **Create a sync code**.
2. Enter the code in the other app, web page or widget.

A change on any device reaches the others in about a minute. There is no account.

Treat the code like a password. Anyone who has it can see and change the list. **Stop on this device** keeps the shared copy, and **Delete the synced list** removes it from the server.

## Quick prices, widget and tray

- **Quick prices** opens a small list. It closes when you click elsewhere.
- **Widget** stays on the desktop and comes back where you left it.
- Closing the main window keeps the app running near the clock. To stop it, right-click that icon and choose **Quit**.
- **Settings** can start the app quietly when you sign in.

On a Linux desktop with no tray, such as plain GNOME, the icon doesn't show. Start the app again from the menu to bring the window back.

## Alerts

The desktop app can notify you once a day when something on your list moves past a limit. The limit is 3% until you change it in **Settings, Alerts**. Alerts use live prices only.

## Look

**Settings, Look** has a light and a dark theme, or follows your computer. Motion can be lively, calm or off.

## GNOME and KDE widgets

Both show your list in the panel, with its prices when you click it. Their settings hold the list, the keys, the sync code and the server address. In GNOME you can also choose the side of the top bar, how many prices show at once and how often they take turns.

## Problems

| You see | Do this |
|---|---|
| Can't reach the Stockisticated server | Start the server, or check its address in the widget's settings |
| Can't reach the price source | Check your connection. The app tries again every 30 seconds |
| Too many requests | Wait. For long Indian lists, add an Upstox token |
| Login expired | Connect that source again in Settings |
| Add a free key in Settings to see this price | US shares need an Alpaca key |
| The source has no price for this | The contract may have expired, or the instrument no longer trades |
| A fund's price looks old | The fund source can lag by several days. The date beside the price is right |
| The Windows app closes at once after installing | It needs Microsoft's WebView2, which the setup normally adds. Install it from Microsoft and start the app again |
