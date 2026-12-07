-- =====================================================================
-- Druni CRM · identidad.sql
-- Identity resolution: decides which source rows are the same person.
-- Paste in Supabase > SQL Editor > New query > Run.
-- Then run:  select * from resolver_identidades();
-- It can be run as many times as needed: it rebuilds the result from scratch
-- and never touches the raw source tables.
-- =====================================================================

-- ---------- Normalisation (used only for comparing; originals are kept) ----------
create or replace function norm_email(e text) returns text
language sql immutable as $$
  select nullif(lower(trim(e)), '')
$$;

-- Spanish phone: keep digits, drop the 34 / 0034 prefix, keep the 9-digit number
create or replace function norm_tel(t text) returns text
language sql immutable as $$
  select case when length(regexp_replace(coalesce(t,''), '\D', '', 'g')) >= 9
              then right(regexp_replace(t, '\D', '', 'g'), 9) end
$$;

-- Name for comparison only: lowercase, no accents, single spaces
create or replace function norm_nombre(n text) returns text
language sql immutable as $$
  select nullif(regexp_replace(trim(translate(lower(coalesce(n,'')),
         'áéíóúüñàèìòùç', 'aeiouunaeiouc')), '\s+', ' ', 'g'), '')
$$;

-- ---------- Resolution routine ----------
create or replace function resolver_identidades()
returns table (paso text, regla text, filas bigint)
language plpgsql as $$
declare
  r record;
  cid bigint;
  cid2 bigint;
begin
  -- Start clean every run (idempotent)
  truncate contacto_fuente, cola_revision restart identity;
  truncate contacto restart identity cascade;

  -- PASS 0 · Online shop: every online customer starts a contact
  for r in select * from src_tienda_online order by id_cliente_web loop
    insert into contacto (email_norm, telefono_norm, nombre, ciudad)
    values (norm_email(r.email), norm_tel(r.telefono), r.nombre_completo, r.ciudad)
    returning contact_id into cid;
    insert into contacto_fuente (contact_id, fuente, id_registro, regla, confianza)
    values (cid, 'src_tienda_online', r.id_cliente_web, 'nuevo', 'alta');
  end loop;

  -- App users
  for r in select * from src_app order by id_app loop
    cid := null;
    -- PASS 1 · same email
    select contact_id into cid from contacto
     where merged_into is null and email_norm = norm_email(r.email) limit 1;
    if cid is not null then
      insert into contacto_fuente (contact_id, fuente, id_registro, regla, confianza)
      values (cid, 'src_app', r.id_app, 'email', 'alta');
    else
      -- PASS 2 · same phone
      select contact_id into cid from contacto
       where merged_into is null and telefono_norm = norm_tel(r.telefono) limit 1;
      if cid is not null then
        insert into contacto_fuente (contact_id, fuente, id_registro, regla, confianza)
        values (cid, 'src_app', r.id_app, 'telefono', 'alta');
      else
        insert into contacto (email_norm, telefono_norm, nombre, ciudad)
        values (norm_email(r.email), norm_tel(r.telefono), r.nombre || ' ' || r.apellidos, r.ciudad)
        returning contact_id into cid;
        insert into contacto_fuente (contact_id, fuente, id_registro, regla, confianza)
        values (cid, 'src_app', r.id_app, 'nuevo', 'alta');
      end if;
    end if;
    update contacto set id_app = r.id_app,
                        id_tarjeta = coalesce(id_tarjeta, nullif(r.id_tarjeta_digital, '')),
                        email_norm = coalesce(email_norm, norm_email(r.email)),
                        telefono_norm = coalesce(telefono_norm, norm_tel(r.telefono)),
                        nombre = r.nombre, apellidos = r.apellidos, tramo_edad = r.tramo_edad
     where contact_id = cid;
  end loop;

  -- Store tills (no email)
  for r in select * from src_cajas order by id_registro_caja loop
    cid := null; cid2 := null;
    -- PASS 3 · digital loyalty card linked to an app account
    if nullif(r.id_tarjeta, '') is not null then
      select contact_id into cid from contacto
       where merged_into is null and id_tarjeta = r.id_tarjeta limit 1;
    end if;
    -- PASS 2 · same phone
    if norm_tel(r.telefono) is not null then
      select contact_id into cid2 from contacto
       where merged_into is null and telefono_norm = norm_tel(r.telefono) limit 1;
    end if;

    if cid is not null and cid2 is not null and cid <> cid2 then
      -- Card and phone point to two different contacts: they are the same person.
      -- Merge: cid2 survives as a pointer to cid, and its links move to cid.
      update contacto set merged_into = cid where contact_id = cid2;
      update contacto_fuente set contact_id = cid where contact_id = cid2;
      update contacto c set email_norm    = coalesce(c.email_norm, o.email_norm),
                            telefono_norm = coalesce(c.telefono_norm, o.telefono_norm)
        from contacto o where c.contact_id = cid and o.contact_id = cid2;
      insert into contacto_fuente (contact_id, fuente, id_registro, regla, confianza)
      values (cid, 'src_cajas', r.id_registro_caja, 'tarjeta_digital+telefono (fusion)', 'media');
    elsif cid is not null then
      insert into contacto_fuente (contact_id, fuente, id_registro, regla, confianza)
      values (cid, 'src_cajas', r.id_registro_caja, 'tarjeta_digital', 'alta');
    elsif cid2 is not null then
      cid := cid2;
      insert into contacto_fuente (contact_id, fuente, id_registro, regla, confianza)
      values (cid, 'src_cajas', r.id_registro_caja, 'telefono', 'alta');
    else
      insert into contacto (telefono_norm, id_tarjeta, nombre, ciudad)
      values (norm_tel(r.telefono), nullif(r.id_tarjeta, ''), r.nombre,
              (select t.ciudad from tiendas t where t.id_tienda = r.id_tienda_alta))
      returning contact_id into cid;
      insert into contacto_fuente (contact_id, fuente, id_registro, regla, confianza)
      values (cid, 'src_cajas', r.id_registro_caja, 'nuevo', 'alta');
    end if;
    update contacto set id_tarjeta = coalesce(id_tarjeta, nullif(r.id_tarjeta, '')),
                        telefono_norm = coalesce(telefono_norm, norm_tel(r.telefono))
     where contact_id = cid;
  end loop;

  -- PASS 4 · same name and city but nothing else in common: review, never merge
  insert into cola_revision (fuente, id_registro, contact_id_candidato, motivo)
  select f.fuente, f.id_registro, b.contact_id, 'Mismo nombre y ciudad, sin email ni teléfono en común'
    from contacto a
    join contacto_fuente f on f.contact_id = a.contact_id and f.regla = 'nuevo'
    join contacto b on b.contact_id < a.contact_id and b.merged_into is null
     and norm_nombre(b.nombre || ' ' || coalesce(b.apellidos,'')) = norm_nombre(a.nombre || ' ' || coalesce(a.apellidos,''))
     and b.ciudad = a.ciudad
   where a.merged_into is null
     and (a.email_norm is distinct from b.email_norm or a.email_norm is null)
     and (a.telefono_norm is distinct from b.telefono_norm or a.telefono_norm is null);

  -- Summary
  return query
    select 'Enlaces por regla'::text, f.regla, count(*) from contacto_fuente f group by f.regla
    union all
    select 'Resultado', 'contactos activos', count(*) from contacto where merged_into is null
    union all
    select 'Resultado', 'contactos fusionados (apuntan a otro)', count(*) from contacto where merged_into is not null
    union all
    select 'Resultado', 'en cola de revisión', count(*) from cola_revision
    order by 1, 3 desc;
end $$;
