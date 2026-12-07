import Link from "next/link";
import { redirect } from "next/navigation";
import { db, fmtEur, fmtInt } from "../../lib/supabase";
import { EstadoBadge } from "../../lib/ui";
import { aplicar, aQuery, describir, ESTRATEGIAS, leerCriterios, Criterios } from "../../lib/segmentos";

export const dynamic = "force-dynamic";

async function guardar(formData: FormData) {
  "use server";
  const nombre = String(formData.get("nombre") ?? "").trim();
  const reglas = JSON.parse(String(formData.get("reglas") ?? "{}"));
  if (!nombre) return;
  const { data, error } = await db().from("segmento").insert({ nombre, reglas_json: reglas }).select("segment_id").single();
  if (error) throw new Error(`Saving segment: ${error.message}`);
  redirect(`/segmentos?${aQuery(reglas)}&guardado=${data.segment_id}`);
}

async function contar(c: Criterios) {
  const { count, error } = await aplicar(db().from("v_perfil").select("contact_id", { count: "exact", head: true }), c);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export default async function Segmentos({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const c = leerCriterios(sp);
  const hayCriterios = Object.keys(c).length > 0;

  const [estrategias, cats, tiendas, guardados] = await Promise.all([
    Promise.all(
      ESTRATEGIAS.map(async (e) => {
        const { count, error } = await db().from(e.vista).select("*", { count: "exact", head: true });
        if (error) throw new Error(`${e.vista}: ${error.message}`);
        return { ...e, n: count ?? 0 };
      })
    ),
    db().from("productos").select("categoria"),
    db().from("tiendas").select("ciudad"),
    db().from("segmento").select("*").order("segment_id", { ascending: false }),
  ]);
  const categorias = Array.from(new Set((cats.data ?? []).map((r: any) => r.categoria))).sort();
  const ciudades = Array.from(new Set((tiendas.data ?? []).map((r: any) => r.ciudad))).sort();
  const savedList = await Promise.all(((guardados.data ?? []) as any[]).map(async (s) => ({ ...s, n: await contar(s.reglas_json ?? {}) })));

  let preview: any[] = [];
  let total = 0;
  if (hayCriterios) {
    const { data, count, error } = await aplicar(
      db().from("v_perfil").select("contact_id,nombre,ciudad,estado_ritmo,categoria_favorita,gasto_12m,canal_contacto", { count: "exact" }),
      c
    ).order("gasto_12m", { ascending: false }).limit(20);
    if (error) throw new Error(error.message);
    preview = data ?? [];
    total = count ?? 0;
  }

  return (
    <>
      <h1>Segments</h1>
      <p className="sub">
        A segment is a rule, not a list: it is saved as its criteria and re-runs on the current data every time it is opened.
        Customers without email or push consent are filtered out inside every rule and can never be included.
      </p>

      <h2>The three strategies</h2>
      <div className="cards">
        {estrategias.map((e) => (
          <div className="card" key={e.clave}>
            <div className="n">{fmtInt(e.n)}</div>
            <div style={{ fontWeight: 700, margin: "6px 0" }}>{e.nombre}</div>
            <div className="l"><b>Rule:</b> {e.regla}</div>
            <div className="l" style={{ marginTop: 6 }}><b>Actions:</b> {e.acciones}</div>
            <p style={{ marginBottom: 0 }}><a className="btn light" href={`/segmentos/export?aud=${e.clave}`}>Download CSV ({fmtInt(e.n)})</a></p>
          </div>
        ))}
      </div>

      <h2>Build a segment</h2>
      <form className="inline" method="get">
        <label>Purchase rhythm
          <select name="estado" defaultValue={c.estado ?? ""}>
            <option value="">Any</option>
            <option value="Al día">Up to date</option>
            <option value="Retrasado">Late</option>
            <option value="Inactivo">Inactive</option>
            <option value="Sin ritmo">No rhythm yet</option>
          </select>
        </label>
        <label>Favourite category
          <select name="categoria" defaultValue={c.categoria ?? ""}>
            <option value="">Any</option>
            {categorias.map((x: string) => <option key={x} value={x}>{x}</option>)}
          </select>
        </label>
        <label>City
          <select name="ciudad" defaultValue={c.ciudad ?? ""}>
            <option value="">Any</option>
            {ciudades.map((x: string) => <option key={x} value={x}>{x}</option>)}
          </select>
        </label>
        <label>Spend 12m at least (€)<input name="gasto_min" type="number" min="0" defaultValue={c.gasto_min ?? ""} style={{ width: 110 }} /></label>
        <label>Channel
          <select name="canal" defaultValue={c.canal ?? ""}>
            <option value="">Any</option>
            <option value="Email">Email</option>
            <option value="Push">Push</option>
          </select>
        </label>
        <label>Makeup
          <select name="maquillaje" defaultValue={c.maquillaje ?? ""}>
            <option value="">Any</option>
            <option value="nunca">Never bought makeup</option>
          </select>
        </label>
        <label>Geo push
          <select name="geo" defaultValue={c.geo ?? ""}>
            <option value="">Any</option>
            <option value="si">Push + location consent</option>
          </select>
        </label>
        <button type="submit">Count</button>
        <Link className="btn light" href="/segmentos">Clear</Link>
      </form>

      {hayCriterios && (
        <div className="card">
          <div className="n">{fmtInt(total)} customers</div>
          <div className="l">{describir(c)}</div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 12, alignItems: "end" }}>
            <form action={guardar} className="inline" style={{ margin: 0 }}>
              <input type="hidden" name="reglas" value={JSON.stringify(c)} />
              <label>Segment name<input name="nombre" required placeholder="e.g. Late skincare buyers Madrid" /></label>
              <button type="submit">Save rule</button>
            </form>
            <a className="btn light" href={`/segmentos/export?${aQuery(c)}`}>Download CSV ({fmtInt(total)})</a>
          </div>
          {sp.guardado && <p className="note">Saved as segment #{sp.guardado}. What is stored is the rule, not these {fmtInt(total)} rows.</p>}
        </div>
      )}

      {hayCriterios && preview.length > 0 && (
        <>
          <p className="muted" style={{ marginTop: 16 }}>Top 20 by spend</p>
          <table>
            <thead><tr><th>ID</th><th>Name</th><th>City</th><th>Rhythm</th><th>Favourite category</th><th className="num">Spend 12m</th><th>Channel</th></tr></thead>
            <tbody>
              {preview.map((p) => (
                <tr key={p.contact_id}>
                  <td><Link href={`/contactos/${p.contact_id}`}>#{p.contact_id}</Link></td>
                  <td>{p.nombre}</td><td>{p.ciudad ?? "—"}</td><td><EstadoBadge e={p.estado_ritmo} /></td>
                  <td>{p.categoria_favorita ?? "—"}</td><td className="num">{fmtEur(p.gasto_12m)}</td><td>{p.canal_contacto}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h2>Saved segments</h2>
      {savedList.length === 0 ? (
        <p className="muted">None yet. Build one above and press “Save rule”.</p>
      ) : (
        <table>
          <thead><tr><th>#</th><th>Name</th><th>Rule</th><th className="num">Customers today</th><th></th></tr></thead>
          <tbody>
            {savedList.map((s) => (
              <tr key={s.segment_id}>
                <td>{s.segment_id}</td>
                <td>{s.nombre}</td>
                <td className="muted" style={{ fontSize: 13 }}>{describir(s.reglas_json ?? {})}</td>
                <td className="num">{fmtInt(s.n)}</td>
                <td><Link href={`/segmentos?${aQuery(s.reglas_json ?? {})}`}>Open</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
