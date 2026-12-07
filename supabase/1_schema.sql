-- =====================================================================
-- Druni CRM · schema.sql
-- Paste this whole file in Supabase > SQL Editor > New query > Run.
-- It creates every table. Data is then imported table by table from CSV.
-- =====================================================================

-- ---------- 1. RAW SOURCES (exactly as they arrive, never edited) ----------

-- Online shop: identifies customers by email
create table src_tienda_online (
  id_cliente_web        text primary key,
  email                 text,
  nombre_completo       text,
  telefono              text,
  ciudad                text,
  fecha_alta            date,
  consent_email         int,
  fecha_consentimiento  date
);

-- Store tills: loyalty card and/or phone, NO email
create table src_cajas (
  id_registro_caja  text primary key,
  id_tarjeta        text,
  tarjeta_digital   int,
  telefono          text,
  nombre            text,
  id_tienda_alta    text,
  fecha_alta        date
);

-- App: app user id, phone, digital card, push and location consent
create table src_app (
  id_app                text primary key,
  nombre                text,
  apellidos             text,
  email                 text,
  telefono              text,
  id_tarjeta_digital    text,
  tramo_edad            text,
  ciudad                text,
  fecha_alta            date,
  consent_email         int,
  consent_push          int,
  consent_ubicacion     int,
  fecha_consentimiento  date
);

-- ---------- 2. EVENTS (what happened; each points to a SOURCE identifier) ----------

create table compras (
  id_linea            text primary key,
  id_pedido           text not null,
  fuente              text not null,        -- 'tienda_online' or 'cajas'
  id_cliente_fuente   text not null,        -- WEB-xxxxx or CAJ-xxxxx
  fecha               date not null,
  id_tienda           text,                 -- empty for online orders
  sku                 text not null,
  cantidad            int,
  precio_unitario     numeric,
  descuento_pct       numeric,
  importe_neto        numeric,
  id_envio_atribuido  text
);

create table comunicaciones (
  id_envio    text primary key,
  canal       text,                         -- 'Email' or 'Push'
  destino     text,                         -- email address or id_app
  fecha_hora  timestamp,
  estrategia  text,                         -- BAU, S1, G1, M1
  campana     text,
  accion      text,
  grupo       text,                         -- Test or Control
  enviado     int,
  entregado   int,
  abierto     int,
  clic        int,
  ref         text
);

create table geo_eventos (
  id_evento        text primary key,
  id_app           text,
  fecha_hora       timestamp,
  id_tienda        text,
  distancia_m      int,
  lat_cliente      numeric,
  lon_cliente      numeric,
  sku_objetivo     text,
  motivo_objetivo  text,
  estado           text,
  motivo_bloqueo   text,
  id_envio         text,
  abierto          int,
  clic             int,
  cita_reservada   int
);

create table muestras (
  id_muestra        text primary key,
  id_registro_caja  text,
  fecha_entrega     date,
  id_tienda         text,
  id_asesor         text,
  sku_muestra       text,
  sku_objetivo      text,
  grupo             text
);

-- ---------- 3. REFERENCE ----------

create table productos (
  sku                     text primary key,
  categoria               text,
  subcategoria            text,
  marca                   text,
  producto                text,
  precio_pvp              numeric,
  duracion_estimada_dias  int,
  marca_propia            int,
  muestra_disponible      int
);

create table tiendas (
  id_tienda          text primary key,
  tienda             text,
  ciudad             text,
  comunidad          text,
  latitud            numeric,
  longitud           numeric,
  tipo               text,
  superficie_m2      int,
  horario_laborable  text,
  geofence_activo    int
);

create table stock (
  id_tienda  text,
  sku        text,
  unidades   int,
  primary key (id_tienda, sku)
);

create table parametros (
  parametro    text primary key,
  valor        text,
  descripcion  text
);

-- ---------- 4. CRM TABLES (filled by the CRM, empty at the start) ----------

-- One row per person. The CRM mints contact_id; email/phone are only matching keys.
create table contacto (
  contact_id         bigserial primary key,
  email_norm         text,
  telefono_norm      text,
  id_tarjeta         text,
  id_app             text,
  nombre             text,
  apellidos          text,
  ciudad             text,
  tramo_edad         text,
  merged_into        bigint references contacto(contact_id),
  created_at         timestamptz default now()
);

-- Which source row became which person, and by which rule
create table contacto_fuente (
  link_id        bigserial primary key,
  contact_id     bigint not null references contacto(contact_id),
  fuente         text not null,             -- src_tienda_online / src_cajas / src_app
  id_registro    text not null,
  regla          text not null,             -- email / telefono / tarjeta_digital / nuevo
  confianza      text,
  created_at     timestamptz default now(),
  unique (fuente, id_registro)
);

-- Possible matches a person must decide (never merged automatically)
create table cola_revision (
  review_id             bigserial primary key,
  fuente                text,
  id_registro           text,
  contact_id_candidato  bigint references contacto(contact_id),
  motivo                text,
  created_at            timestamptz default now()
);

-- Segments are saved as rules, not as lists
create table segmento (
  segment_id   bigserial primary key,
  nombre       text not null,
  reglas_json  jsonb not null,
  created_at   timestamptz default now()
);

-- ---------- 5. READ ACCESS FOR THE WEB APP ----------
-- Data is synthetic. RLS is on, with a read-only policy so the public site can read.
do $$
declare t text;
begin
  foreach t in array array['src_tienda_online','src_cajas','src_app','compras','comunicaciones',
    'geo_eventos','muestras','productos','tiendas','stock','parametros',
    'contacto','contacto_fuente','cola_revision','segmento']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "lectura publica" on %I for select using (true)', t);
  end loop;
end $$;
