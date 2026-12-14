-- Every scrap type gets its own recycled raw material.
--
-- Recycled granules reach raw material stock only through a raw material
-- whose linked_scrap_type_id points at the batch's source scrap type. Until
-- now that link was made by hand in a migration (Old LDPE Pipe → Recycled LD
-- Pipe, Drip Pipe → Recycled Drip Pipe), so a scrap type added from Settings
-- had none: its recycling entries took scrap off stock but the granules never
-- showed up in raw material stock.
--
-- From now on, adding a scrap type also creates "Recycled <name>", linked to
-- it. Scrap types that already exist without one get theirs here; their past
-- recycling entries count at once, since raw_material_stock sums every entry.

-- =========================================================================
-- 1. At most one recycled raw material per scrap type
-- =========================================================================

create unique index if not exists raw_material_types_one_per_scrap_type
  on raw_material_types (linked_scrap_type_id)
  where linked_scrap_type_id is not null;

-- =========================================================================
-- 2. Create (or adopt) the recycled raw material for a scrap type
-- =========================================================================

create or replace function ensure_recycled_raw_material(p_scrap_type_id uuid)
returns void
language plpgsql as $$
declare
  v_scrap scrap_types%rowtype;
  v_name text;
begin
  -- Already linked: nothing to do.
  if exists (select 1 from raw_material_types where linked_scrap_type_id = p_scrap_type_id) then
    return;
  end if;

  select * into v_scrap from scrap_types where id = p_scrap_type_id;
  if not found then
    return;
  end if;

  v_name := 'Recycled ' || v_scrap.name;

  -- A raw material of that name added by hand, and not yet tied to any scrap
  -- type, is adopted rather than duplicated.
  insert into raw_material_types (name, is_recycled_output, linked_scrap_type_id, default_pack_kg, is_active)
  values (v_name, true, p_scrap_type_id, 25, v_scrap.is_active)
  on conflict (name) do update set
    is_recycled_output = true,
    linked_scrap_type_id = excluded.linked_scrap_type_id,
    is_active = true
  where raw_material_types.linked_scrap_type_id is null;

  if not found then
    raise exception 'Raw material "%" already belongs to another scrap type. Choose a different scrap type name.', v_name;
  end if;
end;
$$;
revoke execute on function ensure_recycled_raw_material(uuid) from public;
grant execute on function ensure_recycled_raw_material(uuid) to authenticated;

create or replace function scrap_types_create_recycled_raw_material()
returns trigger
language plpgsql as $$
begin
  perform ensure_recycled_raw_material(new.id);
  return new;
end;
$$;

drop trigger if exists create_recycled_raw_material on scrap_types;
create trigger create_recycled_raw_material
  after insert on scrap_types
  for each row execute function scrap_types_create_recycled_raw_material();

-- =========================================================================
-- 3. Backfill scrap types that have no recycled raw material yet
-- =========================================================================

do $$
declare
  r record;
begin
  for r in
    select s.id from scrap_types s
    where not exists (select 1 from raw_material_types t where t.linked_scrap_type_id = s.id)
  loop
    perform ensure_recycled_raw_material(r.id);
  end loop;
end;
$$;
