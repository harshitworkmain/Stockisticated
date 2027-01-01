# Deployment

Stockisticated isn't hosted yet. Each person runs the server on their own computer. This page covers what works today and what hosting still needs.

## Today

### With Docker

```sh
docker compose up --build
```

| Service | Does |
|---|---|
| `db` | Postgres 17, used unless `DATABASE_URL` points elsewhere |
| `server` | The API on port 8000 |
| `jobs` | Refreshes lists, figures and documents every six hours |
| `web` | The web app on port 8080 |

Ports are open to this computer only. The database password in `compose.yaml` is for development.

### With Supabase

1. Create a free project.
2. Choose **Connect**, then **Session pooler**, and copy the address.
3. Put it in `.env` as `DATABASE_URL`. Write special characters in the password as `%XX`, for example `@` as `%40`.
4. Start the server. It creates its tables on the first start.
5. Run the jobs once to fill them.

### Settings

| Name | Needed | Meaning |
|---|---|---|
| `DATABASE_URL` | yes, outside Docker | Postgres address |
| `FRED_API_KEY` | no | Adds FRED figures |
| `SEC_CONTACT` | no | Adds US filings. An email address, sent only to the SEC |
| `ALLOWED_ORIGINS` | when hosted | Web addresses that may call the API, with commas between them |
| `VITE_SERVER` | when hosted | Server address, set when the apps are built |

## Planned: hosting on AWS

Not started. It is the last step, and uses the owner's AWS credits with Supabase as the database.

Before it goes public:

- [ ] HTTPS and a domain
- [ ] Read the visitor's address from the load balancer, or the request limit counts everyone as one
- [ ] Set `ALLOWED_ORIGINS` and build the apps with `VITE_SERVER`
- [ ] Run the jobs on a schedule
- [ ] Keep secrets in a secret store, not in a file
- [ ] Watch errors, database size and cost, with a spending alert
- [ ] Test a backup by restoring it
- [ ] Settle the open licence questions for CoinPaprika, FRED and the Nasdaq Trader files, listed in the [master context](MASTER_CONTEXT.md#11-known-gaps)
- [ ] Measure how much traffic the server takes
