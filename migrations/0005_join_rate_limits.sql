-- Per-key attempt counters for shop invitation codes (user + IP buckets).
create table if not exists join_rate_limits (
  key_hash text not null,
  window_start integer not null,
  hits integer not null default 0,
  primary key (key_hash, window_start)
);
create index if not exists join_rate_limits_window_idx on join_rate_limits (window_start);
