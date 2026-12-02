-- Sprint 8: feedback from beta testers. Written only by the API; read with webapp/scripts/feedback.py.

set search_path = public, extensions;

create table feedback (
  id         bigserial primary key,
  user_id    uuid references auth.users (id) on delete set null,   -- null: sent without signing in
  message    text not null check (length(message) between 1 and 2000),
  page       text check (page is null or length(page) <= 200),      -- where the tester was, e.g. /report/new
  lang       text check (lang is null or lang in ('en', 'bn')),
  user_agent text check (user_agent is null or length(user_agent) <= 300),
  created_at timestamptz not null default now()
);
create index feedback_created_idx on feedback (created_at desc);
create index feedback_user_idx on feedback (user_id, created_at);

alter table feedback enable row level security;   -- no policies: not readable or writable from the browser
