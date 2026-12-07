-- =====================================================================
-- Druni CRM · vistas.sql
-- Calculated customer profile, the 3 strategies as live rules, and the
-- data quality panel. Views store the RULE, not the rows: every time they
-- are read they are recalculated from the data.
-- Paste in Supabase > SQL Editor > New query > Run.
-- =====================================================================

-- Remove the first version of the views (safe to run more than once)
drop view if exists v_calidad, aud_m1_muestras, v_m1_muestras, aud_g1_geopush, v_g1_eventos,
  aud_s1_serum, v_s1_serum, v_consentimiento, v_compras cascade;
do $$ begin
  if exists (select 1 from pg_class where relname = 'v_perfil' and relkind = 'v') then execute 'drop view v_perfil cascade'; end if;
  if exists (select 1 from pg_class where relname = 'v_perfil' and relkind = 'm') then execute 'drop materialized view v_perfil cascade'; end if;
end $$;
drop materialized view if exists compras_contacto cascade;
drop view if exists v_perfil_calculo cascade;

-- Indexes so joins between sources and contacts are fast
create index if not exists ix_compras_cliente on compras (id_cliente_fuente);
create index if not exists ix_cf_contact on contacto_fuente (contact_id);
create index if not exists ix_muestras_caja on muestras (id_registro_caja);
create index if not exists ix_geo_app on geo_eventos (id_app);
create index if not exists ix_com_destino on comunicaciones (destino);

-- Parameters read from the parametros table
-- Schema written in full: newer PostgreSQL versions (17+) do not search 'public'
-- while recalculating stored (materialized) views.
create or replace function par(p text) returns text
language sql stable set search_path = public
as $$ select valor from public.parametros where parametro = p $$;

-- ---------- 1. Purchases attached to the CRM contact ----------
create or replace view v_compras as
select f.contact_id, c.id_linea, c.id_pedido, c.fuente, c.fecha, c.id_tienda, c.sku,
       p.categoria, p.subcategoria, p.marca, p.producto, p.duracion_estimada_dias,
       c.cantidad, c.importe_neto
  from compras c
  join contacto_fuente f
    on f.id_registro = c.id_cliente_fuente
   and f.fuente = case c.fuente when 'cajas' then 'src_cajas' else 'src_tienda_online' end
  join productos p on p.sku = c.sku;

-- Stored copy, recalculated by refrescar_crm()
create materialized view compras_contacto as select * from v_compras;
create index on compras_contacto (contact_id, fecha);
create index on compras_contacto (contact_id, sku);

-- ---------- 2. Consent per contact (each channel separately) ----------
create or replace view v_consentimiento as
select c.contact_id,
       greatest(coalesce(max(o.consent_email),0), coalesce(max(a.consent_email),0)) as consent_email,
       coalesce(max(a.consent_push),0)      as consent_push,
       coalesce(max(a.consent_ubicacion),0) as consent_ubicacion
  from contacto c
  left join contacto_fuente fo on fo.contact_id = c.contact_id and fo.fuente = 'src_tienda_online'
  left join src_tienda_online o on o.id_cliente_web = fo.id_registro
  left join contacto_fuente fa on fa.contact_id = c.contact_id and fa.fuente = 'src_app'
  left join src_app a on a.id_app = fa.id_registro
 where c.merged_into is null
 group by c.contact_id;

-- ---------- 3. Customer profile (all calculated, never typed by hand) ----------
create or replace view v_perfil_calculo as
with corte as (select par('fecha_corte')::date as hoy, par('inicio_campana')::date as ini),
fechas as (select distinct contact_id, fecha from compras_contacto),
gaps as (
  select contact_id, fecha - lag(fecha) over (partition by contact_id order by fecha) as gap from fechas),
ritmo as (
  select contact_id,
         case when count(gap) >= 2 then round(percentile_cont(0.5) within group (order by gap))::int end as ritmo_compra_dias
    from gaps group by contact_id),
agg as (
  select contact_id, max(fecha) as ultima_compra,
         count(distinct id_pedido) filter (where fecha >= (select hoy from corte) - 365) as pedidos_12m,
         coalesce(sum(importe_neto) filter (where fecha >= (select hoy from corte) - 365),0) as gasto_12m,
         bool_or(categoria = 'Maquillaje') as compra_maquillaje
    from compras_contacto group by contact_id),
fav_cat as (
  select distinct on (contact_id) contact_id, categoria from compras_contacto
   where fecha < (select ini from corte)
   group by contact_id, categoria order by contact_id, sum(importe_neto) desc),
fav_marca as (
  select distinct on (contact_id) contact_id, marca from compras_contacto
   where fecha < (select ini from corte)
   group by contact_id, marca order by contact_id, sum(importe_neto) desc),
fav_tienda as (
  select distinct on (contact_id) contact_id, id_tienda from compras_contacto
   where id_tienda is not null
   group by contact_id, id_tienda order by contact_id, count(*) desc),
fuentes as (
  select contact_id, string_agg(distinct fuente, ' + ' order by fuente) as fuentes, count(*) as n_registros
    from contacto_fuente group by contact_id)
select c.contact_id,
       trim(c.nombre || ' ' || coalesce(c.apellidos,'')) as nombre,
       c.ciudad, c.tramo_edad, c.email_norm as email, c.telefono_norm as telefono, c.id_tarjeta, c.id_app,
       fu.fuentes, fu.n_registros,
       k.consent_email, k.consent_push, k.consent_ubicacion,
       (k.consent_email = 1 or k.consent_push = 1)        as alcanzable,
       (k.consent_push = 1 and k.consent_ubicacion = 1)   as geo_activable,
       case when k.consent_push = 1 and c.id_app is not null then 'Push'
            when k.consent_email = 1 and c.email_norm is not null then 'Email'
            else 'Sin canal' end                          as canal_contacto,
       a.ultima_compra,
       (select hoy from corte) - a.ultima_compra          as dias_desde_ultima,
       coalesce(a.pedidos_12m,0) as pedidos_12m, round(coalesce(a.gasto_12m,0),2) as gasto_12m,
       r.ritmo_compra_dias,
       case when a.ultima_compra is null then 'Sin compras'
            when r.ritmo_compra_dias is null then 'Sin ritmo'
            when ((select hoy from corte) - a.ultima_compra)::numeric / r.ritmo_compra_dias <= par('umbral_retrasado')::numeric then 'Al día'
            when ((select hoy from corte) - a.ultima_compra)::numeric / r.ritmo_compra_dias <= par('umbral_inactivo')::numeric then 'Retrasado'
            else 'Inactivo' end                           as estado_ritmo,
       fc.categoria as categoria_favorita, fm.marca as marca_favorita, ft.id_tienda as tienda_habitual,
       coalesce(a.compra_maquillaje, false) as compra_maquillaje
  from contacto c
  join v_consentimiento k on k.contact_id = c.contact_id
  left join fuentes fu   on fu.contact_id = c.contact_id
  left join agg a        on a.contact_id = c.contact_id
  left join ritmo r      on r.contact_id = c.contact_id
  left join fav_cat fc   on fc.contact_id = c.contact_id
  left join fav_marca fm on fm.contact_id = c.contact_id
  left join fav_tienda ft on ft.contact_id = c.contact_id
 where c.merged_into is null;

-- Stored profile, recalculated by refrescar_crm(). Audiences read from it.
create materialized view v_perfil as select * from v_perfil_calculo;
create unique index on v_perfil (contact_id);

-- ---------- 4. S1 · Serum about to run out (journey) ----------
create or replace view v_s1_serum as
with ult as (
  select distinct on (contact_id) contact_id, sku, producto, marca, fecha, duracion_estimada_dias
    from compras_contacto where subcategoria = 'Sérum'
   order by contact_id, fecha desc)
select u.contact_id, p.nombre, p.canal_contacto, p.alcanzable,
       u.sku, u.producto, u.marca, u.fecha as fecha_ult_compra_serum,
       u.fecha + u.duracion_estimada_dias as fecha_agotamiento_est,
       (u.fecha + u.duracion_estimada_dias) - par('fecha_corte')::date as dias_restantes,
       case when (u.fecha + u.duracion_estimada_dias) - par('fecha_corte')::date < 0 then 'Agotado sin recompra'
            when (u.fecha + u.duracion_estimada_dias) - par('fecha_corte')::date <= par('recordatorio_serum_dias')::int then 'Crítico (T-3)'
            when (u.fecha + u.duracion_estimada_dias) - par('fecha_corte')::date <= par('aviso_serum_dias')::int then 'Aviso (T-10)'
            else 'En ciclo' end as ventana
  from ult u join v_perfil p on p.contact_id = u.contact_id;

-- Audience: from T-10 to T+7 (last reminder) AND reachable.
-- Consent is applied here, inside the rule, not as a filter on the screen.
create or replace view aud_s1_serum as
select * from v_s1_serum
 where dias_restantes between -7 and par('aviso_serum_dias')::int and alcanzable;

-- ---------- 5. G1 · Geo push ----------
create or replace view v_g1_eventos as
select g.*, f.contact_id, t.tienda
  from geo_eventos g
  join contacto_fuente f on f.fuente = 'src_app' and f.id_registro = g.id_app
  join tiendas t on t.id_tienda = g.id_tienda;

-- Audience: app customers with push AND location consent
create or replace view aud_g1_geopush as
select contact_id, nombre, ciudad, id_app, tienda_habitual, categoria_favorita, marca_favorita
  from v_perfil where geo_activable and id_app is not null;

-- ---------- 6. M1 · Active sample ----------
create or replace view v_m1_muestras as
select m.id_muestra, f.contact_id, p.nombre, p.canal_contacto, p.alcanzable,
       m.fecha_entrega, m.id_tienda, m.sku_muestra, m.sku_objetivo, pr.producto as producto_objetivo, m.grupo,
       par('fecha_corte')::date - m.fecha_entrega as dias_desde_entrega,
       (select min(v.fecha) from compras_contacto v
         where v.contact_id = f.contact_id and v.sku = m.sku_objetivo and v.fecha >= m.fecha_entrega) as fecha_compra_objetivo
  from muestras m
  join contacto_fuente f on f.fuente = 'src_cajas' and f.id_registro = m.id_registro_caja
  join v_perfil p on p.contact_id = f.contact_id
  join productos pr on pr.sku = m.sku_objetivo;

-- Audience: sample delivered in the last 21 days, not yet converted, reachable
create or replace view aud_m1_muestras as
select * from v_m1_muestras
 where dias_desde_entrega between 0 and 21 and fecha_compra_objetivo is null and alcanzable;

-- ---------- 7. Data quality panel ----------
create or replace view v_calidad as
with t as (select count(*)::numeric n from v_perfil)
select 1 as orden, 'Contactos con email utilizable' as indicador, count(*) filter (where email is not null) as valor, (select n from t) as total from v_perfil
union all select 2, 'Contactos con algún consentimiento (email o push)', count(*) filter (where alcanzable), (select n from t) from v_perfil
union all select 3, 'Registros de fuente unidos a un contacto ya existente', (select count(*) from contacto_fuente where regla <> 'nuevo'), (select count(*) from contacto_fuente)
union all select 4, 'Registros en cola de revisión (sin fusionar)', (select count(*) from cola_revision), (select count(*) from contacto_fuente)
union all select 5, 'Contactos sin compra en 24 meses', count(*) filter (where ultima_compra is null or dias_desde_ultima > 730), (select n from t) from v_perfil
union all select 6, 'Contactos sin ningún canal disponible', count(*) filter (where canal_contacto = 'Sin canal'), (select n from t) from v_perfil
order by 1;

-- ---------- 8. Recalculate the stored profile ----------
-- Run after loading new data or after resolver_identidades(). In a real CRM this runs every night.
create or replace function refrescar_crm() returns text
language plpgsql as $$
begin
  refresh materialized view compras_contacto;
  refresh materialized view v_perfil;
  return 'Profile recalculated: ' || (select count(*) from v_perfil) || ' contacts';
end $$;

-- ---------- 9. Read-only access for the web app ----------
grant select on all tables in schema public to anon;
grant execute on all functions in schema public to anon;
-- The web must never run the routines that rebuild data
revoke execute on function resolver_identidades() from anon, public;
revoke execute on function refrescar_crm() from anon, public;

-- Calculate the profile now
select refrescar_crm();
