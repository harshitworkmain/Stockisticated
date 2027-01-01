import hashlib
import json
import os
import re
from contextlib import asynccontextmanager
from typing import Annotated, Any

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from . import edgar
from .db import migrate, pool
from .documents import described
from .economy import CREDITS, PERIODS, SERIES
from .fred import fred
from .limits import limit
from .relay import relay

MAX_SYNC_BYTES = 64_000
CODE = re.compile(r"[a-z2-7]{26}")


@asynccontextmanager
async def lifespan(_):
    migrate()
    pool.open()
    yield
    pool.close()


app = FastAPI(title="Stockisticated", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get(
        "ALLOWED_ORIGINS",
        "http://localhost:5173,http://localhost:8080,tauri://localhost,http://tauri.localhost",
    ).split(","),
    allow_methods=["GET", "PUT", "DELETE"],
    allow_headers=["authorization", "content-type"],
)


@app.get("/health")
def health():
    with pool.connection() as conn:
        conn.execute("select 1")
    return {"ok": True}


@app.get("/v1/instruments", dependencies=[Depends(limit)])
def instruments(
    q: Annotated[str, Query(min_length=1, max_length=40)],
    segment: Annotated[list[str] | None, Query(max_length=10)] = None,
):
    """Same order as `find` in src/app/src-tauri/src/hub.rs."""
    text = re.sub(r"([\\%_])", r"\\\1", q.strip())
    with pool.connection() as conn:
        return conn.execute(
            """
            select segment, symbol, name, isin, ids, expiry from instruments
            where (upper(symbol) like upper(%(q)s) || '%%' or name ilike all(%(words)s))
              and (%(segments)s::text[] is null or segment = any(%(segments)s))
            order by upper(symbol) <> upper(%(q)s),
                     case when segment = 'fund' then 2
                          when segment = 'bond' then 3
                          when symbol ~ ' (CE|PE) ' then 4
                          when expiry is not null then 1 else 0 end,
                     upper(symbol) not like upper(%(q)s) || '%%',
                     case when segment in ('bse_equity', 'bse_index') then 1
                          when segment = 'us_equity' then 2 else 0 end, expiry nulls first,
                     name not ilike %(q)s || '%%',
                     not (name ilike '%%direct%%' and name ilike '%%growth%%'), length(symbol), symbol
            limit 20
            """,
            {"q": text, "words": [f"%{word}%" for word in text.split()], "segments": segment},
        ).fetchall()


@app.get("/v1/economy", dependencies=[Depends(limit)])
def economy():
    """A year of each daily series and the last 13 values of the others, oldest first."""
    with pool.connection() as conn:
        rows = conn.execute(
            """
            select id, max(read_at)::date as read_on, array_agg(day order by day) as days,
                   array_agg(value order by day) as values
            from (select *, row_number() over (partition by id order by day desc) as n from economy) e
            where n <= 13 or (id = any(%s) and n <= 260) group by id
            """,
            ([id for id, *_, source in SERIES if PERIODS[source] == "day"],),
        ).fetchall()
    found = {row["id"]: row for row in rows}
    shown = [series for series in SERIES if series[0] in found]
    read_on = {
        source: max(found[s[0]]["read_on"] for s in shown if s[3] == source) for *_, source in shown
    }
    return {
        "series": [
            {
                "id": id,
                "name": name,
                "unit": unit,
                "period": PERIODS[source],
                "points": list(zip(found[id]["days"], found[id]["values"], strict=True)),
            }
            for id, name, unit, source in shown
        ],
        "credits": [
            {"text": CREDITS[source][0].format(day=day), "url": CREDITS[source][1]}
            for source, day in read_on.items()
        ],
    }


app.get("/v1/fred", dependencies=[Depends(limit)])(fred)
app.get("/v1/relay", dependencies=[Depends(limit)])(relay)


@app.get("/v1/filings", dependencies=[Depends(limit)])
def filings(
    isin: Annotated[list[str], Query(max_length=100)] = (),
    symbol: Annotated[list[str], Query(max_length=30)] = (),
):
    """`isin` finds what we read from company pages, `symbol` the SEC filings of US companies."""
    with pool.connection() as conn:
        covered = conn.execute(
            """
            select isin, min(company) as company from pages
            where isin = any(%s) and last_read is not null group by isin
            """,
            (list(isin),),
        ).fetchall()
        found = conn.execute(
            """
            select isin, title, url, page, first_seen, backlog from filings
            where isin = any(%s) order by first_seen desc, title limit 1000
            """,
            (list(isin),),
        ).fetchall()
    official, symbols = edgar.filings(symbol)
    rows = [described(row) | {"symbol": None} for row in found] + official
    rows.sort(key=lambda row: str(row["date"] or ""), reverse=True)
    return {"covered": [row["isin"] for row in covered] + symbols, "filings": rows}


@app.get("/v1/companies", dependencies=[Depends(limit)])
def companies():
    """Companies whose own pages we read."""
    with pool.connection() as conn:
        return conn.execute(
            """
            select distinct on (isin) segment, symbol, name, isin, ids, expiry
            from instruments join pages using (isin)
            where last_read is not null and segment in ('nse_equity', 'bse_equity')
            order by isin, segment desc
            """
        ).fetchall()


def sync_id(authorization: Annotated[str, Header()]) -> bytes:
    code = authorization.removeprefix("Bearer ")
    if not CODE.fullmatch(code):
        raise HTTPException(401, "Not a sync code")
    return hashlib.sha256(code.encode()).digest()


class Sync(BaseModel):
    version: int = Field(ge=0)
    data: Any


SyncId = Annotated[bytes, Depends(sync_id)]


@app.get("/v1/sync", dependencies=[Depends(limit)])
def read_sync(id: SyncId):
    with pool.connection() as conn:
        row = conn.execute("select version, data from sync where id = %s", (id,)).fetchone()
    if not row:
        raise HTTPException(404, "Nothing saved under this code")
    return row


@app.put("/v1/sync", dependencies=[Depends(limit)])
def write_sync(id: SyncId, body: Sync):
    """`version` is the one the client last saw, 0 for a new code."""
    if len(json.dumps(body.data)) > MAX_SYNC_BYTES:
        raise HTTPException(413, "Too large")
    with pool.connection() as conn:
        if body.version == 0:
            row = conn.execute(
                """insert into sync (id, version, data) values (%s, 1, %s)
                   on conflict do nothing returning version""",
                (id, Jsonb(body.data)),
            ).fetchone()
        else:
            row = conn.execute(
                """update sync set version = version + 1, data = %s, updated_at = now()
                   where id = %s and version = %s returning version""",
                (Jsonb(body.data), id, body.version),
            ).fetchone()
        if row:
            return row
        current = conn.execute("select version, data from sync where id = %s", (id,)).fetchone()
    if not current:
        raise HTTPException(404, "Nothing saved under this code")
    return JSONResponse(current, 409)


@app.delete("/v1/sync", dependencies=[Depends(limit)], status_code=204)
def delete_sync(id: SyncId):
    with pool.connection() as conn:
        conn.execute("delete from sync where id = %s", (id,))
