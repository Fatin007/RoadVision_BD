-- Sprint 5: data for the pipeline viewer (/report/[id]) and the "My reports" page.
-- Both run with the caller's rights, so RLS decides visibility: anyone sees finished
-- reports; signed-in users also see their own reports in any state.

create or replace function report_detail(p_id uuid)
returns table (id uuid, status report_status, pothole_id bigint, lat float8, lng float8,
               location_source loc_source, accuracy_m real, media_type text, pothole_count int,
               max_confidence real, mask_area_ratio real, detections jsonb, image_width int,
               image_height int, processing_ms int, model text, error text,
               captured_at timestamptz, created_at timestamptz, is_mine boolean,
               authority_name text, authority_name_bn text, authority_kind authority_kind,
               stages jsonb)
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
                   from report_stages s where s.report_id = r.id), '{}'::jsonb)
  from reports r
  left join potholes p on p.id = r.pothole_id
  left join authorities a on a.id = p.authority_id
  where r.id = p_id;
$$;

create or replace function my_reports(p_limit int default 100)
returns table (id uuid, status report_status, created_at timestamptz, pothole_id bigint,
               pothole_count int, max_confidence real, error text, authority_name text,
               detected_public_id text)
language sql stable
set search_path = public, extensions
as $$
  select r.id, r.status, r.created_at, r.pothole_id, r.pothole_count, r.max_confidence, r.error,
         a.name,
         (select s.public_id from report_stages s where s.report_id = r.id and s.stage = 'detected')
  from reports r
  left join potholes p on p.id = r.pothole_id
  left join authorities a on a.id = p.authority_id
  where r.user_id = auth.uid()
  order by r.created_at desc
  limit least(greatest(p_limit, 1), 500);
$$;
