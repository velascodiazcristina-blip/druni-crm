import Link from "next/link";
import { notFound } from "next/navigation";
import { db, fmtDate, fmtEur, fmtInt } from "../../../lib/supabase";
import { Consent, EstadoBadge } from "../../../lib/ui";

export const dynamic = "force-dynamic";

const FUENTE_EN: Record<string, string> = {
  src_tienda_online: "Online shop",
  src_cajas: "Store tills",
  src_app: "App",
};

const REGLA_EN: Record<string, string> = {
  nuevo: "First appearance (new contact)",
  email: "Same email",
  telefono: "Same phone",
  tarjeta_digital: "App digital card = till card",
};

type Evento = { fecha: string; tipo: string; detalle: string; importe?: number; canal?: string };

async function rows(table: string, build: (q: any) => any) {
  const { data, error } = await build(db().from(table).select("*"));
  if (error) throw new Error(`${table}: ${error.message}`);
  return (data ?? []) as any[];
}

export default async function Ficha({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cid = parseInt(id);
  if (!cid) notFound();

  const perfil = (await rows("v_perfil", (q) => q.eq("contact_id", cid)))[0];
  if (!perfil) notFound();

  const links = await rows("contacto_fuente", (q) => q.eq("contact_id", cid).order("link_id"));
  const ids = (f: string) => links.filter((l) => l.fuente === f).map((l) => l.id_registro);
  const destinos = [perfil.email, perfil.id_app].filter(Boolean);

  const [online, cajas, app, compras, comms, geo, muestras, serum, revision] = await Promise.all([
    ids("src_tienda_online").length ? rows("src_tienda_online", (q) => q.in("id_cliente_web", ids("src_tienda_online"))) : [],
    ids("src_cajas").length ? rows("src_cajas", (q) => q.in("id_registro_caja", ids("src_cajas"))) : [],
    ids("src_app").length ? rows("src_app", (q) => q.in("id_app", ids("src_app"))) : [],
    rows("compras_contacto", (q) => q.eq("contact_id", cid).order("fecha", { ascending: false })),
    destinos.length ? rows("comunicaciones", (q) => q.in("destino", destinos).order("fecha_hora", { ascending: false }).limit(60)) : [],
    rows("v_g1_eventos", (q) => q.eq("contact_id", cid).order("fecha_hora", { ascending: false }).limit(30)),
    rows("v_m1_muestras", (q) => q.eq("contact_id", cid)),
    rows("v_s1_serum", (q) => q.eq("contact_id", cid)),
    rows("cola_revision", (q) => q.eq("contact_id_candidato", cid)),
  ]);

  // Purchases grouped by order / ticket
  const pedidos = new Map<string, { fecha: string; fuente: string; tienda: string | null; total: number; productos: string[] }>();
  for (const c of compras) {
    const p = pedidos.get(c.id_pedido) ?? { fecha: c.fecha, fuente: c.fuente, tienda: c.id_tienda, total: 0, productos: [] };
    p.total += Number(c.importe_neto ?? 0);
    p.productos.push(`${c.producto} (${c.marca})`);
    pedidos.set(c.id_pedido, p);
  }

  // One timeline with everything this person did, from every source
  const timeline: Evento[] = [
    ...Array.from(pedidos.entries()).map(([pid, p]) => ({
      fecha: p.fecha,
      tipo: p.fuente === "cajas" ? `Store purchase ${p.tienda ?? ""}` : "Online order",
      detalle: `${pid} · ${p.productos.join(", ")}`,
      importe: p.total,
      canal: p.fuente === "cajas" ? "Tills" : "Online",
    })),
    ...comms.map((m) => ({
      fecha: m.fecha_hora,
      tipo: `${m.canal} · ${m.estrategia}`,
      detalle: `${m.accion}${m.grupo === "Control" ? " (control group, not sent)" : ""}${m.abierto ? " · opened" : ""}${m.clic ? " · clicked" : ""}`,
      canal: m.canal,
    })),
    ...geo.map((g) => ({
      fecha: g.fecha_hora,
      tipo: "Geofence",
      detalle: `${g.tienda} at ${g.distancia_m} m · ${g.estado}${g.motivo_bloqueo ? ` (${g.motivo_bloqueo})` : ""}`,
      canal: "App",
    })),
    ...muestras.map((m) => ({
      fecha: m.fecha_entrega,
      tipo: "Sample given",
      detalle: `${m.producto_objetivo}${m.fecha_compra_objetivo ? ` · bought on ${fmtDate(m.fecha_compra_objetivo)}` : " · not bought yet"}`,
      canal: "Tills",
    })),
  ].sort((a, b) => (a.fecha < b.fecha ? 1 : -1));

  const raw = (f: string) => (f === "src_tienda_online" ? online : f === "src_cajas" ? cajas : app);
  const rawKey = (f: string) => (f === "src_tienda_online" ? "id_cliente_web" : f === "src_cajas" ? "id_registro_caja" : "id_app");
  const s1 = serum[0];

  return (
    <>
      <p><Link href="/contactos">← Contacts</Link></p>
      <h1>{perfil.nombre} <span className="muted">#{perfil.contact_id}</span></h1>
      <p className="sub">
        {perfil.ciudad ?? "—"} · {perfil.tramo_edad ?? "age n/a"} · {fmtInt(perfil.n_registros)} source records resolved into this person
      </p>

      <div className="grid2">
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Profile (calculated)</h2>
          <dl>
            <dt>Purchase rhythm</dt><dd><EstadoBadge e={perfil.estado_ritmo} /> {perfil.ritmo_compra_dias ? `buys every ~${perfil.ritmo_compra_dias} days` : ""}</dd>
            <dt>Last purchase</dt><dd>{fmtDate(perfil.ultima_compra)} {perfil.dias_desde_ultima != null ? `(${perfil.dias_desde_ultima} days ago)` : ""}</dd>
            <dt>Orders / spend 12m</dt><dd>{fmtInt(perfil.pedidos_12m)} · {fmtEur(perfil.gasto_12m)}</dd>
            <dt>Favourite category</dt><dd>{perfil.categoria_favorita ?? "—"}</dd>
            <dt>Favourite brand</dt><dd>{perfil.marca_favorita ?? "—"}</dd>
            <dt>Usual shop</dt><dd>{perfil.tienda_habitual ?? "—"}</dd>
            <dt>Serum (S1)</dt><dd>{s1 ? `${s1.producto} · runs out ${fmtDate(s1.fecha_agotamiento_est)} · ${s1.ventana}` : "No serum bought"}</dd>
          </dl>
        </div>
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Consent and reachability</h2>
          <p>
            <Consent on={perfil.consent_email} label="Email" />
            <Consent on={perfil.consent_push} label="Push" />
            <Consent on={perfil.consent_ubicacion} label="Location" />
          </p>
          <dl>
            <dt>Contact channel</dt><dd>{perfil.canal_contacto}</dd>
            <dt>Reachable</dt><dd>{perfil.alcanzable ? "Yes" : "No · excluded from every audience"}</dd>
            <dt>Geo push possible</dt><dd>{perfil.geo_activable ? "Yes" : "No"}</dd>
            <dt>Email (normalised)</dt><dd>{perfil.email ?? "—"}</dd>
            <dt>Phone (normalised)</dt><dd>{perfil.telefono ?? "—"}</dd>
            <dt>Loyalty card / app</dt><dd>{perfil.id_tarjeta ?? "—"} · {perfil.id_app ?? "—"}</dd>
          </dl>
        </div>
      </div>

      <h2>Source records resolved into this contact</h2>
      <p className="muted">Exactly as each system sent them. The rule column says why the CRM decided they are the same person.</p>
      <table>
        <thead><tr><th>Source</th><th>Record</th><th>Rule that matched</th><th>As it arrived</th></tr></thead>
        <tbody>
          {links.map((l) => {
            const r = raw(l.fuente).find((x) => x[rawKey(l.fuente)] === l.id_registro) ?? {};
            const shown = Object.entries(r)
              .filter(([k, v]) => v !== null && v !== "" && k !== rawKey(l.fuente))
              .map(([k, v]) => `${k}: ${v}`)
              .join(" · ");
            return (
              <tr key={l.link_id}>
                <td>{FUENTE_EN[l.fuente] ?? l.fuente}</td>
                <td>{l.id_registro}</td>
                <td>{REGLA_EN[l.regla] ?? l.regla}</td>
                <td className="muted" style={{ fontSize: 13 }}>{shown}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {revision.length > 0 && (
        <p className="note">
          {revision.length} other record(s) share this name and city but no email or phone. They were sent to the review queue and NOT merged.
        </p>
      )}

      <h2>Timeline · {timeline.length} events from every source</h2>
      <table>
        <thead><tr><th>Date</th><th>Event</th><th>Detail</th><th className="num">Amount</th></tr></thead>
        <tbody>
          {timeline.slice(0, 80).map((e, i) => (
            <tr key={i}>
              <td style={{ whiteSpace: "nowrap" }}>{fmtDate(e.fecha)}</td>
              <td style={{ whiteSpace: "nowrap" }}>{e.tipo}</td>
              <td className="muted">{e.detalle}</td>
              <td className="num">{e.importe != null ? fmtEur(e.importe) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {timeline.length > 80 && <p className="muted">Showing the 80 most recent events.</p>}
    </>
  );
}
