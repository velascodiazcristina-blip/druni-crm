import Link from "next/link";
import { db, fmtDate, fmtEur, fmtInt } from "../../lib/supabase";
import { Consent, EstadoBadge } from "../../lib/ui";

export const dynamic = "force-dynamic";
const PAGE = 50;

export default async function Contactos({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const q = (sp.q ?? "").replace(/[,()%]/g, " ").trim();
  const estado = sp.estado ?? "";
  const page = Math.max(1, parseInt(sp.p ?? "1") || 1);

  let query = db()
    .from("v_perfil")
    .select("contact_id,nombre,ciudad,fuentes,n_registros,estado_ritmo,ultima_compra,gasto_12m,canal_contacto,consent_email,consent_push,consent_ubicacion", { count: "exact" })
    .order("contact_id")
    .range((page - 1) * PAGE, page * PAGE - 1);
  if (q) query = query.or(`nombre.ilike.%${q}%,email.ilike.%${q}%,telefono.ilike.%${q}%,id_tarjeta.ilike.%${q}%,id_app.ilike.%${q}%`);
  if (estado) query = query.eq("estado_ritmo", estado);

  const { data, count, error } = await query;
  if (error) throw new Error(error.message);
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));
  const link = (p: number) => `/contactos?${new URLSearchParams({ q, estado, p: String(p) })}`;

  return (
    <>
      <h1>Contacts</h1>
      <p className="sub">One row per person. Consent is shown per channel; customers without consent never enter an audience.</p>

      <form className="inline" method="get">
        <label>Search (name, email, phone, card, app ID)<input name="q" defaultValue={q} placeholder="e.g. lopez or 677109150" /></label>
        <label>Purchase rhythm
          <select name="estado" defaultValue={estado}>
            <option value="">All</option>
            <option value="Al día">Up to date</option>
            <option value="Retrasado">Late</option>
            <option value="Inactivo">Inactive</option>
            <option value="Sin ritmo">No rhythm yet</option>
            <option value="Sin compras">No purchases</option>
          </select>
        </label>
        <button type="submit">Search</button>
      </form>

      <p className="muted">{fmtInt(count)} contacts · page {page} of {pages}</p>
      <table>
        <thead>
          <tr>
            <th>ID</th><th>Name</th><th>City</th><th>Sources</th><th>Rhythm</th>
            <th>Last purchase</th><th className="num">Spend 12m</th><th>Consent</th>
          </tr>
        </thead>
        <tbody>
          {(data ?? []).map((c: any) => (
            <tr key={c.contact_id}>
              <td><Link href={`/contactos/${c.contact_id}`}>#{c.contact_id}</Link></td>
              <td><Link href={`/contactos/${c.contact_id}`}>{c.nombre}</Link></td>
              <td>{c.ciudad ?? "—"}</td>
              <td className="muted">{(c.fuentes ?? "").replace(/src_/g, "").replace("tienda_online", "online").replace("cajas", "tills")}</td>
              <td><EstadoBadge e={c.estado_ritmo} /></td>
              <td>{fmtDate(c.ultima_compra)}</td>
              <td className="num">{fmtEur(c.gasto_12m)}</td>
              <td>
                <Consent on={c.consent_email} label="Email" />
                <Consent on={c.consent_push} label="Push" />
                <Consent on={c.consent_ubicacion} label="Location" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="pager">
        {page > 1 && <Link className="btn light" href={link(page - 1)}>← Previous</Link>}
        {page < pages && <Link className="btn light" href={link(page + 1)}>Next →</Link>}
      </div>
    </>
  );
}
