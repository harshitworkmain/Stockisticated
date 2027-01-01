create table economy (
    id text not null,
    day date not null,
    value double precision not null,
    read_at timestamptz not null default now(),
    primary key (id, day)
);
alter table economy enable row level security;
