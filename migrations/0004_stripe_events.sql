create table if not exists stripe_events (
  id text primary key,
  event_type text not null,
  created_at timestamptz not null default now()
);
