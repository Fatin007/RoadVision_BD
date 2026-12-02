-- Sprint 7: video reports, admins who can reject reports, and the daily upload limit.

set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Video: which frame of the video was used.
-- ---------------------------------------------------------------------------

alter table reports
  add column video_duration_s real check (video_duration_s is null or video_duration_s >= 0),
  add column video_frame_s    real check (video_frame_s is null or video_frame_s >= 0);

-- ---------------------------------------------------------------------------
-- Moderation
-- ---------------------------------------------------------------------------

alter table reports
  add column rejected_at   timestamptz,
  add column rejected_by   uuid references auth.users (id) on delete set null,
  add column reject_reason text check (reject_reason is null or length(reject_reason) <= 500);

-- Users who may reject reports. Added with webapp/scripts/make_admin.py.
create table admins (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table admins enable row level security;   -- no policies: not readable from the browser

-- Is the signed-in user an admin? (The website uses it to show the Reject button;
-- the API checks the table itself before rejecting anything.)
create or replace function is_admin()
returns boolean
language sql stable
security definer
set search_path = public, extensions
as $$
  select exists (select 1 from admins where user_id = auth.uid());
$$;
revoke execute on function is_admin() from public;
grant execute on function is_admin() to anon, authenticated;

-- Recompute a pothole's counts from its finished reports, e.g. after one was rejected.
-- A pothole left with no reports has report_count = 0, which hides it everywhere.
create or replace function recount_pothole(p_id bigint)
returns void
language sql
set search_path = public, extensions
as $$
  update potholes p
  set report_count      = s.n,
      max_confidence    = s.max_conf,
      first_reported_at = coalesce(s.first_at, p.first_reported_at),
      last_reported_at  = coalesce(s.last_at, p.last_reported_at)
  from (
    select count(*)::int as n, max(r.max_confidence) as max_conf,
           min(r.created_at) as first_at, max(r.created_at) as last_at
    from reports r
    where r.pothole_id = p_id and r.status = 'done'
  ) s
  where p.id = p_id;
$$;
revoke execute on function recount_pothole(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- report_detail gains the video fields (return type changes, so drop and recreate).
-- ---------------------------------------------------------------------------

drop function if exists report_detail(uuid);

create function report_detail(p_id uuid)
returns table (id uuid, status report_status, pothole_id bigint, lat float8, lng float8,
               location_source loc_source, accuracy_m real, media_type text, pothole_count int,
               max_confidence real, mask_area_ratio real, detections jsonb, image_width int,
               image_height int, processing_ms int, model text, error text,
               captured_at timestamptz, created_at timestamptz, is_mine boolean,
               authority_name text, authority_name_bn text, authority_kind authority_kind,
               stages jsonb, video_duration_s real, video_frame_s real)
language sql stable
set search_path = public, extensions
as $$
  select r.id, r.status, r.pothole_id, ST_Y(r.location::geometry), ST_X(r.location::geometry),
         r.location_source, r.accuracy_m, r.media_type, r.pothole_count, r.max_confidence,
         r.mask_area_ratio, r.detections, r.image_width, r.image_height, r.processing_ms, r.model,
         r.error, r.captured_at, r.created_at,
         coalesce(r.user_id = auth.uid(), false),
         a.name, a.name_bn, a.kind,
         coalesce((select jsonb_object_agg(s.stage, jsonb_build_object(
                             'public_id', s.public_id, 'width', s.width, 'height', s.height))
                   from report_stages s where s.report_id = r.id), '{}'::jsonb),
         r.video_duration_s, r.video_frame_s
  from reports r
  left join potholes p on p.id = r.pothole_id
  left join authorities a on a.id = p.authority_id
  where r.id = p_id;
$$;

-- ---------------------------------------------------------------------------
-- Daily limit: counts a user's reports since midnight Bangladesh time.
-- Failed reports (server errors) do not count. Uses reports_user_idx (user_id, created_at).
-- ---------------------------------------------------------------------------


create or replace function reports_today(p_user uuid)
returns int
language sql stable
set search_path = public, extensions
as $$
  select count(*)::int
  from reports
  where user_id = p_user
    and status <> 'failed'
    and created_at >= date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka';
$$;
revoke execute on function reports_today(uuid) from public, anon, authenticated;
