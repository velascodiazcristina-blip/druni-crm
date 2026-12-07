-- =====================================================================
-- Druni CRM · web.sql
-- Two small views for the Data quality screen, and permission for the
-- web to SAVE segment rules (only that table, only inserting).
-- Paste in Supabase > SQL Editor > New query > Run.
-- =====================================================================

-- Identity rule: how many source records each rule resolved
create or replace view v_identidad_resumen as
select regla, count(*) as filas from contacto_fuente group by regla;

-- Review queue with the names of both sides
create or replace view v_cola_revision as
select r.review_id, r.fuente, r.id_registro, r.motivo,
       f.contact_id  as contacto_del_registro,
       a.nombre      as nombre_registro,
       a.ciudad,
       r.contact_id_candidato,
       b.nombre      as nombre_candidato
  from cola_revision r
  join contacto_fuente f on f.fuente = r.fuente and f.id_registro = r.id_registro
  join v_perfil a on a.contact_id = f.contact_id
  join v_perfil b on b.contact_id = r.contact_id_candidato;

grant select on v_identidad_resumen, v_cola_revision to anon;

-- Segments: the web may ADD a saved rule. It cannot change or delete anything.
grant insert on segmento to anon;
grant usage, select on sequence segmento_segment_id_seq to anon;
drop policy if exists "guardar segmentos" on segmento;
create policy "guardar segmentos" on segmento for insert to anon with check (true);

select 'OK: views and segment permission created' as resultado;
