-- CivicOS 0024: residents without a municipality, and the employee portal
--
-- Residents now sign up once, without choosing a municipality. They pick the municipality on each complaint, see all
-- their own complaints together, and can browse any active municipality's public dashboard. Staff still belong to
-- exactly one municipality, and every staff rule is unchanged.
--
-- How a resident acts "in" a municipality: app.as_citizen_of(org) sets, for the rest of the current transaction only,
-- the JWT claims {org_id: org, role: 'citizen'}. Row Level Security then gives exactly the access a resident member
-- of that municipality always had (published figures, wards, categories, submitting a complaint) and nothing more.
-- It is called only from the functions below, each of which is one PostgREST transaction.

-- ---------------------------------------------------------------------------------------------- residents
alter table public.users alter column organization_id drop not null;
alter table public.users drop constraint if exists users_org_required;
alter table public.users add constraint users_org_required check (organization_id is not null or role = 'citizen');

-- a resident reads their own complaints in every municipality
drop policy if exists citizen_read_own on public.complaints;
create policy citizen_read_own on public.complaints for select to authenticated
  using (citizen_id = (select auth.uid()));

-- staff see the names of the residents who reported their municipality's complaints
drop policy if exists reporter_read on public.users;
create policy reporter_read on public.users for select to authenticated
  using ((select app.role()) in ('city_admin', 'dept_officer', 'field_worker')
         and exists (select 1 from public.complaints c
                      where c.citizen_id = users.id and c.organization_id = (select app.org_id())));

create or replace function app.org_is_active(p_org text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.organizations o where o.id::text = p_org and o.status = 'active')
$$;

create or replace function app.as_citizen_of(p_org uuid) returns void
language plpgsql set search_path = public as $$
declare
  v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = 'P0001'; end if;
  if app.role() is distinct from 'citizen' then
    raise exception 'Only residents can act in another municipality' using errcode = 'P0001';
  end if;
  if p_org is null or not app.org_is_active(p_org::text) then
    raise exception 'That municipality was not found' using errcode = 'P0001';
  end if;
  perform set_config('request.jwt.claims', jsonb_set(v_claims, '{app_metadata}',
    coalesce(v_claims -> 'app_metadata', '{}'::jsonb)
      || jsonb_build_object('org_id', p_org, 'role', 'citizen', 'department_id', null))::text, true);
end $$;

-- active municipalities, for the resident's pickers
create or replace function public.org_directory() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'slug', o.slug, 'name', o.name) order by o.name), '[]'::jsonb)
    from organizations o where o.status = 'active'
$$;

-- a municipality's public dashboard, as a resident of it
create or replace function public.citizen_dashboard(p_org uuid, p_year int default null, p_zone uuid default null,
                                                    p_issue text default null) returns jsonb
language plpgsql set search_path = public, extensions as $$
begin
  perform app.as_citizen_of(p_org);
  return jsonb_build_object(
    'data', public.dashboard_data(p_year, p_zone, p_issue),
    'zones', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by code) from city_zones), '[]'::jsonb),
    'city', (select name from cities limit 1));
end $$;

-- what the report form needs for a municipality: categories, wards and the ward map
create or replace function public.complaint_form(p_org uuid) returns jsonb
language plpgsql set search_path = public, extensions as $$
begin
  perform app.as_citizen_of(p_org);
  return jsonb_build_object(
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from complaint_categories), '[]'::jsonb),
    'wards', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code, 'name', name) order by code) from city_zones), '[]'::jsonb),
    'zones', public.map_data(null, null) -> 'zones');
end $$;

-- a resident reports a problem to the municipality they choose
create or replace function public.submit_complaint_to(
  p_org uuid, p_category uuid, p_description text, p_zone uuid default null,
  p_lon double precision default null, p_lat double precision default null, p_photo_path text default null
) returns jsonb
language plpgsql set search_path = public, extensions as $$
begin
  perform app.as_citizen_of(p_org);
  -- category, ward and photo must belong to that municipality (RLS now shows only its rows)
  if p_category is not null and not exists (select 1 from complaint_categories where id = p_category) then
    raise exception 'Choose a category of this municipality' using errcode = 'P0001';
  end if;
  if p_zone is not null and not exists (select 1 from city_zones where id = p_zone) then
    raise exception 'Choose a ward of this municipality' using errcode = 'P0001';
  end if;
  if p_photo_path is not null and split_part(p_photo_path, '/', 1) <> p_org::text then
    raise exception 'The photo was uploaded for another municipality' using errcode = 'P0001';
  end if;
  return public.submit_complaint(p_category, p_description, p_zone, p_lon, p_lat, p_photo_path);
end $$;

-- a resident's own complaints, in every municipality
create or replace function public.my_complaints(p_status text default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from complaints
                                                                  where citizen_id = auth.uid() group by status) t), '{}'::jsonb),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'reference', c.reference, 'municipality', o.name, 'category', cc.name, 'ward', z.code,
               'status', c.status, 'severity', c.severity, 'created_at', c.created_at,
               'description', left(c.description, 140), 'expected_days', c.expected_days,
               'is_duplicate', c.duplicate_of is not null) order by c.created_at desc)
        from complaints c
        join organizations o on o.id = c.organization_id
        left join complaint_categories cc on cc.id = c.category_id
        left join city_zones z on z.id = c.zone_id
       where c.citizen_id = auth.uid() and (p_status is null or c.status = p_status)), '[]'::jsonb))
$$;

-- one of the resident's own complaints, with its history (same shape as complaint_detail)
create or replace function public.my_complaint_detail(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'complaint', (
      select to_jsonb(c) - 'geom' - 'organization_id' - 'ai_scores' - 'ai_duplicates' || jsonb_build_object(
               'municipality', o.name, 'category', cc.name, 'ward', z.name, 'department', d.name,
               'citizen', cu.full_name, 'assignee', au.full_name,
               'duplicate', (select jsonb_build_object('id', x.id, 'reference', x.reference, 'status', x.status)
                               from complaints x where x.id = c.duplicate_of and x.citizen_id = auth.uid()))
        from complaints c
        join organizations o on o.id = c.organization_id
        left join complaint_categories cc on cc.id = c.category_id
        left join city_zones z on z.id = c.zone_id
        left join departments d on d.id = c.department_id
        left join users cu on cu.id = c.citizen_id
        left join users au on au.id = c.assignee_id
       where c.id = p_id and c.citizen_id = auth.uid()),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('from', h.from_status, 'to', h.to_status, 'note', h.note, 'at', h.created_at,
                                          'actor', case when h.actor_id is null then 'System'
                                                        when h.actor_id = auth.uid() then 'You' else 'Municipal staff' end)
                       order by h.created_at, h.id)
        from complaint_history h join complaints c on c.id = h.complaint_id
       where h.complaint_id = p_id and c.citizen_id = auth.uid()), '[]'::jsonb),
    'staff', '[]'::jsonb,
    'categories', '[]'::jsonb)
$$;

-- photos: a resident uploads into <municipality>/<own id>/ of an active municipality, and reads their own folder;
-- that municipality's staff read it through the existing "read within own organization" policy
drop policy if exists "complaint photos: residents upload for a municipality" on storage.objects;
create policy "complaint photos: residents upload for a municipality" on storage.objects for insert to authenticated
  with check (bucket_id = 'complaint-photos' and (select app.role()) = 'citizen'
              and (storage.foldername(name))[2] = (select auth.uid())::text
              and app.org_is_active((storage.foldername(name))[1]));
drop policy if exists "complaint photos: residents read their own" on storage.objects;
create policy "complaint photos: residents read their own" on storage.objects for select to authenticated
  using (bucket_id = 'complaint-photos' and (storage.foldername(name))[2] = (select auth.uid())::text);

-- existing residents become residents of no single municipality; their complaints keep their municipality
update public.users set organization_id = null where role = 'citizen' and organization_id is not null;

-- ---------------------------------------------------------------------------------------------- employees
-- the signed-in employee's own work: complaints and tasks assigned to them
create or replace function public.my_work() returns jsonb
language sql stable set search_path = public, extensions as $$
  with mine as (
    select c.*, cc.name as category_name, z.code as ward_code, z.name as ward_name
      from complaints c
      left join complaint_categories cc on cc.id = c.category_id
      left join city_zones z on z.id = c.zone_id
     where c.assignee_id = auth.uid()
  ), tasks as (
    select t.* from work_tasks t where t.assignee_id = auth.uid()
  )
  select jsonb_build_object(
    'kpis', jsonb_build_object(
      'assigned', (select count(*) from mine where status = 'assigned'),
      'in_progress', (select count(*) from mine where status = 'in_progress'),
      'resolved_7d', (select count(*) from mine where resolved_at > now() - interval '7 days'),
      'closed_30d', (select count(*) from mine where status = 'verified' and verified_at > now() - interval '30 days'),
      'overdue', (select count(*) from mine where status in ('assigned', 'in_progress') and expected_days is not null
                    and created_at + make_interval(days => expected_days::int) < now()),
      'open_tasks', (select count(*) from tasks where status not in ('done', 'cancelled', 'completed'))),
    'complaints', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'reference', reference, 'category', category_name, 'ward', ward_code, 'ward_name', ward_name,
        'status', status, 'severity', severity, 'description', left(description, 160), 'created_at', created_at,
        'assigned_at', assigned_at, 'resolved_at', resolved_at, 'verified_at', verified_at, 'expected_days', expected_days,
        'overdue', status in ('assigned', 'in_progress') and expected_days is not null
                   and created_at + make_interval(days => expected_days::int) < now(),
        'lat', lat, 'lon', lon)
      order by case status when 'in_progress' then 0 when 'assigned' then 1 when 'resolved' then 2 else 3 end,
               case severity when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end, created_at)
      from mine where status <> 'verified' or verified_at > now() - interval '30 days'), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'reference', reference, 'title', title, 'kind', kind, 'priority', priority, 'status', status,
        'due_at', due_at, 'created_at', created_at, 'complaint_id', complaint_id) order by due_at nulls last, created_at)
      from tasks where status not in ('cancelled') and (completed_at is null or completed_at > now() - interval '30 days')), '[]'::jsonb))
$$;

-- the municipality's employees with their workload, for administrators and officers
create or replace function public.employee_overview() returns jsonb
language sql stable set search_path = public, extensions as $$
  select jsonb_build_object(
    'employees', coalesce((select jsonb_agg(jsonb_build_object(
        'id', u.id, 'name', u.full_name, 'email', u.email, 'role', u.role, 'department', d.name,
        'department_id', u.department_id, 'active', u.is_active, 'joined', u.created_at,
        'open', (select count(*) from complaints c where c.assignee_id = u.id and c.status in ('assigned', 'in_progress')),
        'in_progress', (select count(*) from complaints c where c.assignee_id = u.id and c.status = 'in_progress'),
        'resolved_30d', (select count(*) from complaints c where c.assignee_id = u.id and c.resolved_at > now() - interval '30 days'),
        'open_tasks', (select count(*) from work_tasks t where t.assignee_id = u.id and t.status not in ('done', 'cancelled', 'completed')))
      order by u.role, u.full_name)
      from users u left join departments d on d.id = u.department_id
     where u.organization_id = app.org_id() and u.role in ('city_admin', 'dept_officer', 'field_worker')), '[]'::jsonb),
    'unassigned', (select count(*) from complaints c where c.organization_id = app.org_id()
                     and c.status in ('submitted', 'classified')),
    'departments', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from departments
                               where organization_id = app.org_id()), '[]'::jsonb))
$$;

revoke all on function app.as_citizen_of(uuid) from public, anon;
revoke all on function public.org_directory(), public.citizen_dashboard(uuid, int, uuid, text), public.complaint_form(uuid),
  public.submit_complaint_to(uuid, uuid, text, uuid, double precision, double precision, text),
  public.my_complaints(text), public.my_complaint_detail(uuid), public.my_work(), public.employee_overview() from public, anon;
grant execute on function app.as_citizen_of(uuid), app.org_is_active(text) to authenticated;
grant execute on function public.org_directory(), public.citizen_dashboard(uuid, int, uuid, text), public.complaint_form(uuid),
  public.submit_complaint_to(uuid, uuid, text, uuid, double precision, double precision, text),
  public.my_complaints(text), public.my_complaint_detail(uuid), public.my_work(), public.employee_overview() to authenticated;
