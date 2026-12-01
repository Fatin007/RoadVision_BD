-- RoadVision BD: initial schema (Sprint 1)
-- Apply with: python webapp/scripts/migrate.py
--
-- Tables      admin_areas, authorities, potholes, reports, report_stages, notifications
-- Functions   in_bangladesh, authority_for_point, potholes_in_bbox, potholes_in_area,
--             reports_near, search_areas, area_boundary   (public, callable via supabase.rpc)
--             cluster_report                              (server only)
-- Security    RLS on every table. The browser (anon / authenticated) can only read public
--             data; all writes go through the API with the service-role key.

create extension if not exists postgis with schema extensions;
set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

create type admin_level    as enum ('country', 'division', 'district', 'upazila');
create type authority_kind as enum ('city_corporation', 'cantonment_board', 'pourashava', 'upazila_lged', 'rhd');
create type report_status  as enum ('processing', 'done', 'no_pothole', 'failed', 'rejected');
create type loc_source     as enum ('exif', 'device', 'video_meta', 'manual');
create type stage_name     as enum ('original', 'enhanced', 'restored', 'morphology', 'segmented', 'detected');
create type pothole_status as enum ('open', 'notified', 'acknowledged', 'fixed');

-- ---------------------------------------------------------------------------
-- Administrative areas (BBS boundaries via geoBoundaries): search, map outlines,
-- and the "is this point in Bangladesh" check.
-- ---------------------------------------------------------------------------

create table admin_areas (
  id         serial primary key,
  source_id  text not null unique,                 -- geoBoundaries shapeID
  level      admin_level not null,
  name       text not null,
  name_bn    text,
  alt_names  text[] not null default '{}',         -- other spellings, e.g. Chattogram / Chittagong
  parent_id  int references admin_areas (id),
  boundary   geography (MultiPolygon, 4326) not null
);
create index admin_areas_boundary_idx on admin_areas using gist (boundary);
create index admin_areas_level_idx    on admin_areas (level);
create index admin_areas_parent_idx   on admin_areas (parent_id);

-- ---------------------------------------------------------------------------
-- Authorities: who is responsible for roads at a location.
-- ---------------------------------------------------------------------------

create table authorities (
  id               serial primary key,
  code             text not null unique,           -- stable key, e.g. 'cc:dhaka-south', 'upazila:<shapeID>'
  name             text not null,
  name_bn          text,
  alt_names        text[] not null default '{}',
  kind             authority_kind not null,
  priority         int not null,                   -- lower wins: 1 city corp / cantonment, 2 pourashava, 3 upazila
  boundary         geography (MultiPolygon, 4326) not null,
  boundary_quality text not null default 'official'
                   check (boundary_quality in ('official', 'approximate')),
  area_id          int references admin_areas (id), -- the upazila, for upazila_lged
  district_id      int references admin_areas (id),
  email            text,                           -- private: never readable by the browser
  notify_enabled   boolean not null default false, -- private
  website          text
);
create index authorities_boundary_idx on authorities using gist (boundary);
create index authorities_kind_idx     on authorities (kind);

-- ---------------------------------------------------------------------------
-- Potholes (clusters of reports at one spot) and reports
-- ---------------------------------------------------------------------------

create table potholes (
  id                bigserial primary key,
  location          geography (Point, 4326) not null,
  authority_id      int references authorities (id),
  status            pothole_status not null default 'open',
  report_count      int not null default 0,
  max_confidence    real,
  first_reported_at timestamptz not null default now(),
  last_reported_at  timestamptz not null default now(),
  notified_at       timestamptz
);
create index potholes_location_idx  on potholes using gist (location);
create index potholes_authority_idx on potholes (authority_id);

create table reports (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid references auth.users (id) on delete set null,
  pothole_id      bigint references potholes (id) on delete set null,
  location        geography (Point, 4326) not null,
  location_source loc_source not null,
  accuracy_m      real check (accuracy_m is null or accuracy_m >= 0),
  media_type      text not null check (media_type in ('image', 'video')),
  status          report_status not null default 'processing',
  pothole_count   int check (pothole_count is null or pothole_count >= 0),
  max_confidence  real check (max_confidence is null or max_confidence between 0 and 1),
  mask_area_ratio real check (mask_area_ratio is null or mask_area_ratio between 0 and 1),
  error           text,                            -- why processing failed (status = 'failed')
  captured_at     timestamptz,
  created_at      timestamptz not null default now()
);
create index reports_location_idx on reports using gist (location);
create index reports_pothole_idx  on reports (pothole_id);
create index reports_user_idx     on reports (user_id, created_at desc);
create index reports_status_idx   on reports (status);

create table report_stages (
  report_id uuid not null references reports (id) on delete cascade,
  stage     stage_name not null,
  public_id text not null,                          -- Cloudinary: roadvision/<report_id>/<stage>
  width     int,
  height    int,
  primary key (report_id, stage)
);

create table notifications (
  id           bigserial primary key,
  authority_id int not null references authorities (id),
  pothole_ids  bigint[] not null,
  sent_at      timestamptz not null default now(),
  provider_id  text,
  status       text not null
);
create index notifications_authority_idx on notifications (authority_id, sent_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- Supabase gives anon/authenticated broad table grants by default; these policies
-- are what actually limits them. No insert/update/delete policies exist, so only
-- the service role (the API) can write.
-- ---------------------------------------------------------------------------

alter table admin_areas   enable row level security;
alter table authorities   enable row level security;
alter table potholes      enable row level security;
alter table reports       enable row level security;
alter table report_stages enable row level security;
alter table notifications enable row level security;

create policy "public read" on admin_areas for select using (true);
create policy "public read" on authorities for select using (true);
create policy "public read" on potholes    for select using (true);

create policy "done reports, or your own" on reports for select
  using (status = 'done' or user_id = auth.uid());

-- Visible exactly when the parent report is visible (the subquery is itself filtered by RLS).
create policy "stages of visible reports" on report_stages for select
  using (exists (select 1 from reports r where r.id = report_stages.report_id));

-- notifications: no policies, so not readable from the browser.

-- Hide authority contact details from the browser (column-level privileges).
revoke select on authorities from anon, authenticated;
grant select (id, code, name, name_bn, alt_names, kind, priority, boundary, boundary_quality,
              area_id, district_id, website)
  on authorities to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Functions for the website (supabase.rpc). They run with the caller's rights,
-- so RLS still applies. Parameters are prefixed p_ to avoid clashing with columns.
-- ---------------------------------------------------------------------------

-- Is the point inside Bangladesh? 1 km tolerance for the simplified coastline.
create or replace function in_bangladesh(p_lat float8, p_lng float8)
returns boolean
language sql stable
set search_path = public, extensions
as $$
  select exists (
    select 1 from admin_areas
    where level = 'country'
      and ST_DWithin(boundary, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography, 1000)
  );
$$;

-- The authority responsible for a point. Smallest-priority area that covers it;
-- if none does (gaps in simplified boundaries), the nearest within 2 km.
create or replace function authority_for_point(p_lat float8, p_lng float8)
returns table (id int, code text, name text, name_bn text, kind authority_kind, boundary_quality text)
language sql stable
set search_path = public, extensions
as $$
  with pt as (
    select ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography as g
  ),
  covering as (
    select a.id, a.code, a.name, a.name_bn, a.kind, a.boundary_quality
    from authorities a, pt
    where ST_Covers(a.boundary, pt.g)
    order by a.priority, ST_Area(a.boundary)
    limit 1
  ),
  nearest as (
    select a.id, a.code, a.name, a.name_bn, a.kind, a.boundary_quality
    from authorities a, pt
    where not exists (select 1 from covering)
      and ST_DWithin(a.boundary, pt.g, 2000)
    order by ST_Distance(a.boundary, pt.g), a.priority
    limit 1
  )
  select * from covering
  union all
  select * from nearest;
$$;

-- Potholes inside the visible map rectangle.
create or replace function potholes_in_bbox(
  p_west float8, p_south float8, p_east float8, p_north float8, p_limit int default 2000)
returns table (id bigint, lat float8, lng float8, status pothole_status, report_count int,
               max_confidence real, last_reported_at timestamptz, authority_id int)
language sql stable
set search_path = public, extensions
as $$
  select p.id, ST_Y(p.location::geometry), ST_X(p.location::geometry), p.status, p.report_count,
         p.max_confidence, p.last_reported_at, p.authority_id
  from potholes p
  where p.report_count > 0
    and p.location && ST_MakeEnvelope(p_west, p_south, p_east, p_north, 4326)::geography
  order by p.last_reported_at desc
  limit least(greatest(p_limit, 1), 5000);
$$;

-- Potholes inside a searched area. p_type: 'authority' or 'admin'.
create or replace function potholes_in_area(p_type text, p_id int, p_limit int default 5000)
returns table (id bigint, lat float8, lng float8, status pothole_status, report_count int,
               max_confidence real, last_reported_at timestamptz, authority_id int)
language sql stable
set search_path = public, extensions
as $$
  with b as (
    select a.boundary from authorities a where p_type = 'authority' and a.id = p_id
    union all
    select r.boundary from admin_areas r where p_type = 'admin' and r.id = p_id
  )
  select p.id, ST_Y(p.location::geometry), ST_X(p.location::geometry), p.status, p.report_count,
         p.max_confidence, p.last_reported_at, p.authority_id
  from potholes p, b
  where p.report_count > 0
    and ST_Covers(b.boundary, p.location)
  order by p.last_reported_at desc
  limit least(greatest(p_limit, 1), 5000);
$$;

-- Finished reports within p_radius_m metres of a point (default 20 ft = 6.1 m, max 100 m).
create or replace function reports_near(p_lat float8, p_lng float8, p_radius_m float8 default 6.1)
returns table (id uuid, pothole_id bigint, lat float8, lng float8, distance_m float8,
               location_source loc_source, accuracy_m real, media_type text, pothole_count int,
               max_confidence real, captured_at timestamptz, created_at timestamptz,
               original_public_id text, detected_public_id text)
language sql stable
set search_path = public, extensions
as $$
  with pt as (
    select ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography as g
  )
  select r.id, r.pothole_id, ST_Y(r.location::geometry), ST_X(r.location::geometry),
         ST_Distance(r.location, pt.g), r.location_source, r.accuracy_m, r.media_type,
         r.pothole_count, r.max_confidence, r.captured_at, r.created_at,
         (select s.public_id from report_stages s where s.report_id = r.id and s.stage = 'original'),
         (select s.public_id from report_stages s where s.report_id = r.id and s.stage = 'detected')
  from reports r, pt
  where r.status = 'done'
    and ST_DWithin(r.location, pt.g, least(greatest(p_radius_m, 0), 100))
  order by r.created_at desc
  limit 200;
$$;

-- Typeahead for the area search box: city corporations, cantonments and pourashavas,
-- plus divisions, districts and upazilas. Matches English, Bangla and alternative spellings.
create or replace function search_areas(p_q text, p_limit int default 10)
returns table (area_type text, id int, name text, name_bn text, subtype text, parent_name text)
language sql stable
set search_path = public, extensions
as $$
  with q as (
    select '%' || e || '%' as pat, e || '%' as pre
    from (select replace(replace(replace(trim(p_q), '\', '\\'), '%', '\%'), '_', '\_') as e) x
    where length(trim(p_q)) >= 2
  ),
  hits as (
    select 'authority'::text as area_type, a.id, a.name, a.name_bn, a.kind::text as subtype,
           d.name as parent_name,
           case when a.name ilike q.pre or a.name_bn ilike q.pre then 0 else 1 end as rank,
           0 as level_order
    from authorities a
    cross join q
    left join admin_areas d on d.id = a.district_id
    where a.kind <> 'upazila_lged'
      and (a.name ilike q.pat or a.name_bn ilike q.pat
           or exists (select 1 from unnest(a.alt_names) n where n ilike q.pat))
    union all
    select 'admin', r.id, r.name, r.name_bn, r.level::text, par.name,
           case when r.name ilike q.pre or r.name_bn ilike q.pre
                     or exists (select 1 from unnest(r.alt_names) n where n ilike q.pre)
                then 0 else 1 end,
           case r.level when 'division' then 1 when 'district' then 2 else 3 end
    from admin_areas r
    cross join q
    left join admin_areas par on par.id = r.parent_id
    where r.level <> 'country'
      and (r.name ilike q.pat or r.name_bn ilike q.pat
           or exists (select 1 from unnest(r.alt_names) n where n ilike q.pat))
  )
  select h.area_type, h.id, h.name, h.name_bn, h.subtype, h.parent_name
  from hits h
  order by h.rank, h.level_order, h.name
  limit least(greatest(p_limit, 1), 50);
$$;

-- Simplified outline (GeoJSON) and bounding box of a searched area, for drawing and zooming.
create or replace function area_boundary(p_type text, p_id int, p_tolerance float8 default 0.0005)
returns table (name text, geojson json, west float8, south float8, east float8, north float8)
language sql stable
set search_path = public, extensions
as $$
  with b as (
    select a.name, a.boundary::geometry as g from authorities a where p_type = 'authority' and a.id = p_id
    union all
    select r.name, r.boundary::geometry from admin_areas r where p_type = 'admin' and r.id = p_id
  )
  select b.name,
         ST_AsGeoJSON(ST_SimplifyPreserveTopology(b.g, greatest(p_tolerance, 0)), 6)::json,
         ST_XMin(b.g), ST_YMin(b.g), ST_XMax(b.g), ST_YMax(b.g)
  from b;
$$;

-- ---------------------------------------------------------------------------
-- Server-only: attach a finished report to the pothole within p_radius_m, or create
-- a new pothole. Serialised with an advisory lock so two reports of the same spot
-- arriving together can't create two potholes.
-- ---------------------------------------------------------------------------

create or replace function cluster_report(p_report_id uuid, p_radius_m float8 default 6.1)
returns bigint
language plpgsql
set search_path = public, extensions
as $$
declare
  r   reports;
  pid bigint;
  aid int;
begin
  select * into r from reports where id = p_report_id for update;
  if not found then
    raise exception 'report % not found', p_report_id;
  end if;
  if r.pothole_id is not null then
    return r.pothole_id;
  end if;

  perform pg_advisory_xact_lock(hashtext('roadvision.cluster_report'));

  select p.id into pid
  from potholes p
  where ST_DWithin(p.location, r.location, p_radius_m)
  order by ST_Distance(p.location, r.location)
  limit 1
  for update;

  if pid is null then
    select a.id into aid
    from authority_for_point(ST_Y(r.location::geometry), ST_X(r.location::geometry)) a;

    insert into potholes (location, authority_id, report_count, max_confidence,
                          first_reported_at, last_reported_at)
    values (r.location, aid, 1, r.max_confidence, r.created_at, r.created_at)
    returning id into pid;
  else
    update potholes
    set report_count     = report_count + 1,
        max_confidence   = greatest(max_confidence, r.max_confidence),
        last_reported_at = greatest(last_reported_at, r.created_at),
        status           = case when status = 'fixed' then 'open'::pothole_status else status end
    where id = pid;
  end if;

  update reports set pothole_id = pid where id = p_report_id;
  return pid;
end;
$$;

revoke execute on function cluster_report(uuid, float8) from public, anon, authenticated;
