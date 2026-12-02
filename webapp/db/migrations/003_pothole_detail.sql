-- Sprint 4: one pothole with its location and responsible authority, for the pothole page.
-- (Reading the potholes table directly returns the location as binary geography.)

create or replace function pothole_detail(p_id bigint)
returns table (id bigint, lat float8, lng float8, status pothole_status, report_count int,
               max_confidence real, first_reported_at timestamptz, last_reported_at timestamptz,
               notified_at timestamptz, authority_id int, authority_name text, authority_name_bn text,
               authority_kind authority_kind, boundary_quality text)
language sql stable
set search_path = public, extensions
as $$
  select p.id, ST_Y(p.location::geometry), ST_X(p.location::geometry), p.status, p.report_count,
         p.max_confidence, p.first_reported_at, p.last_reported_at, p.notified_at,
         a.id, a.name, a.name_bn, a.kind, a.boundary_quality
  from potholes p
  left join authorities a on a.id = p.authority_id
  where p.id = p_id
    and p.report_count > 0;
$$;
