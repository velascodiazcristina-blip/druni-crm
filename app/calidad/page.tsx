import Link from "next/link";
import { db, fmtInt } from "../../lib/supabase";

export const dynamic = "force-dynamic";

const EN: Record<string, string> = {
  "Contactos con email utilizable": "Contacts with a usable email",
  "Contactos con algún consentimiento (email o push)": "Contacts with email or push consent",
  "Registros de fuente unidos a un contacto ya existente": "Source records joined to an existing contact",
  "Registros en cola de revisión (sin fusionar)": "Source records in the review queue (not merged)",
  "Contactos sin compra en 24 meses": "Contacts with no purchase in 24 months",
  "Contactos sin ningún canal disponible": "Contacts reachable on no channel",
};

const PORQUE: Record<number, string> = {
  1: "Caps every email audience we will ever build.",
  2: "The legal ceiling of any campaign.",
  3: "Duplicates the CRM removed on day one.",
  4: "Possible matches a person must check; never merged automatically.",
  5: "The stale part of the base.",
  6: "Customers we store but cannot contact: capture consent at the till.",
};

const PASOS = [
  { paso: "0", regla: "nuevo", texto: "First appearance of a person: the CRM mints a new contact_id", accion: "New contact" },
  { paso: "1", regla: "email", texto: "Same normalised email (trim, lowercase): app ↔ online shop", accion: "Merge automatically" },
  { paso: "2", regla: "telefono", texto: "Same normalised phone (digits only, +34 / 0034 removed): any source", accion: "Merge automatically" },
  { paso: "3", regla: "tarjeta_digital", texto: "Loyalty card in the till = digital card in the app", accion: "Merge automatically" },
  { paso: "4", regla: "revision", texto: "Same name and city, no email or phone in common", accion: "Review queue, NO merge" },
];

export default async function Calidad() {
  const [cal, res, cola] = await Promise.all([
    db().from("v_calidad").select("*").order("orden"),
    db().from("v_identidad_resumen").select("*"),
    db().from("v_cola_revision").select("*"),
  ]);
  for (const r of [cal, res, cola]) if (r.error) throw new Error(r.error.message);
  const porRegla = new Map<string, number>((res.data ?? []).map((r: any) => [r.regla, Number(r.filas)]));
  porRegla.set("revision", (cola.data ?? []).length);
  const totalRegistros = Array.from(porRegla.entries()).filter(([k]) => k !== "revision").reduce((a, [, v]) => a + v, 0);

  return (
    <>
      <h1>Data quality</h1>
      <p className="sub">Every number is calculated live from the data. Each one is shown with its total, because a figure without its denominator says nothing.</p>

      <table>
        <thead><tr><th>Indicator</th><th className="num">Count</th><th className="num">Of total</th><th className="num">Share</th><th>Why it matters</th></tr></thead>
        <tbody>
          {(cal.data ?? []).map((r: any) => (
            <tr key={r.orden}>
              <td>{EN[r.indicador] ?? r.indicador}</td>
              <td className="num"><b>{fmtInt(r.valor)}</b></td>
              <td className="num">{fmtInt(r.total)}</td>
              <td className="num">{r.total ? `${((100 * r.valor) / r.total).toFixed(1)}%` : "—"}</td>
              <td className="muted">{PORQUE[r.orden]}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Identity rule</h2>
      <p className="muted">
        The CRM mints its own contact_id. Email, phone and loyalty card are only used to find a person, never as the primary key.
        Rules run in this order; a record matched by an earlier rule is never reconsidered. Every match is recorded with the rule that made it.
      </p>
      <table>
        <thead><tr><th>Pass</th><th>Rule</th><th>Action</th><th className="num">Records</th></tr></thead>
        <tbody>
          {PASOS.map((p) => (
            <tr key={p.paso}>
              <td>{p.paso}</td><td>{p.texto}</td><td>{p.accion}</td>
              <td className="num">{fmtInt(porRegla.get(p.regla) ?? 0)}</td>
            </tr>
          ))}
          <tr><td></td><td><b>Total source records</b></td><td></td><td className="num"><b>{fmtInt(totalRegistros)}</b></td></tr>
        </tbody>
      </table>

      <h2>Review queue</h2>
      <p className="muted">Same name and city but no email or phone in common. Merging them on the name alone could join two different people, so the CRM leaves the decision to a person.</p>
      <table>
        <thead><tr><th>Record</th><th>Name in that record</th><th>City</th><th>Possible match</th><th>Reason</th></tr></thead>
        <tbody>
          {(cola.data ?? []).map((r: any) => (
            <tr key={r.review_id}>
              <td>{r.id_registro} <Link href={`/contactos/${r.contacto_del_registro}`}>(#{r.contacto_del_registro})</Link></td>
              <td>{r.nombre_registro}</td>
              <td>{r.ciudad ?? "—"}</td>
              <td><Link href={`/contactos/${r.contact_id_candidato}`}>#{r.contact_id_candidato} {r.nombre_candidato}</Link></td>
              <td className="muted">{r.motivo}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
