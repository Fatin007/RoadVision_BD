-- Sprint 6: public summary for /authority/[id].
-- SECURITY DEFINER so it can read the date of the last email from the private
-- notifications table; it returns only counts and that date, never contacts.

create or replace function authority_summary(p_id int)
returns table (id int, name text, name_bn text, kind authority_kind, boundary_quality text,
               website text, district_name text, open_count int, notified_count int,
               acknowledged_count int, fixed_count int, report_count int,
               last_notified_at timestamptz, notifications_enabled boolean)
language sql stable
security definer
set search_path = public, extensions
as $$
  select a.id, a.name, a.name_bn, a.kind, a.boundary_quality, a.website, d.name,
         count(p.id) filter (where p.status = 'open')::int,
         count(p.id) filter (where p.status = 'notified')::int,
         count(p.id) filter (where p.status = 'acknowledged')::int,
         count(p.id) filter (where p.status = 'fixed')::int,
         coalesce(sum(p.report_count), 0)::int,
         (select max(n.sent_at) from notifications n where n.authority_id = a.id and n.status = 'sent'),
         a.notify_enabled
  from authorities a
  left join admin_areas d on d.id = a.district_id
  left join potholes p on p.authority_id = a.id and p.report_count > 0
  where a.id = p_id
  group by a.id, d.name;
$$;

revoke execute on function authority_summary(int) from public;
grant execute on function authority_summary(int) to anon, authenticated, service_role;
