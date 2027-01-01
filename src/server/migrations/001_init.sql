create extension if not exists pg_trgm;

create table instruments (
    key text primary key,
    segment text not null,
    symbol text not null,
    name text not null,
    isin text,
    ids jsonb not null
);
create index instruments_symbol on instruments (upper(symbol) text_pattern_ops);
create index instruments_name on instruments using gin (name gin_trgm_ops);

create table pages (
    url text primary key,
    isin text not null,
    company text not null,
    last_read timestamptz,
    problem text
);

create table filings (
    url text primary key,
    isin text not null,
    title text not null,
    page text not null references pages (url),
    first_seen timestamptz not null default now(),
    backlog boolean not null
);
create index filings_isin on filings (isin, first_seen desc);

create table sync (
    id bytea primary key,
    version integer not null,
    data jsonb not null,
    updated_at timestamptz not null default now()
);

-- Supabase exposes tables over its own API unless row security is on.
alter table instruments enable row level security;
alter table pages enable row level security;
alter table filings enable row level security;
alter table sync enable row level security;
