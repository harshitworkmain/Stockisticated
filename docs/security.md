# Security and privacy

## Where things are kept

| What | Desktop app | Web app | GNOME | KDE |
|---|---|---|---|---|
| Price keys | System keyring | Browser storage | System keyring | Plain text in the widget's settings |
| Watchlist | SQLite file | Browser storage | GNOME settings | Widget settings |
| Sync code | SQLite file | Browser storage | System keyring | Widget settings |

The Angel One PIN is never saved. The web app and the KDE widget warn that their storage is weaker, so use read-only keys there.

## What leaves the device

| To | What |
|---|---|
| Each price source | The instruments you look at, and your key for that source |
| The Stockisticated server | Search words, the companies whose documents you open, and your list if sync is on |
| Anyone else | Nothing. There is no tracking, advertising or account |

## The server

- It never receives price keys.
- It stores a SHA-256 hash of each sync code. A code has 26 random characters, too many to guess.
- It limits each address to 120 requests a minute and a shared list to 64,000 characters.
- Every query passes values separately from the SQL text.
- `/v1/relay` only fetches addresses that match two fixed patterns, so it can't be used to reach other machines.
- Every table has row level security on, so Supabase's public API shows nothing.

## Secrets in the repository

`.env` is ignored by git and left out of Docker images. Before each commit, check what is about to be saved:

```sh
git diff --cached --name-only
```

If a key is ever committed, cancel it at the provider first. Removing it from git afterwards doesn't make it safe, because the repository is public.

## Known limits

- The Windows and Linux packages aren't signed, and there is no automatic update.
- Anyone with a sync code can change or delete that list.
- No outside security review has been done.

## Report a problem

Open a private report under **Security** on the GitHub repository if it is turned on there. Otherwise open an issue that says you found a security problem, without the details.
