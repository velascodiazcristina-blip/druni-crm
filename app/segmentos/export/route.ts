import { db } from "../../../lib/supabase";
import { aplicar, ESTRATEGIAS, leerCriterios } from "../../../lib/segmentos";

export const dynamic = "force-dynamic";

// CSV export with ONLY the fields a campaign needs: who, how to reach them, and why they are in.
// No phone, no address, no spend: exporting everything is the easiest governance mistake.
function csv(rows: any[], cols: string[]) {
  const esc = (v: any) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
}

export async function GET(req: Request) {
  const sp = Object.fromEntries(new URL(req.url).searchParams.entries());
  let rows: any[] = [];
  let cols: string[] = [];
  let nombre = "segment";

  const est = ESTRATEGIAS.find((e) => e.clave === sp.aud);
  if (est) {
    cols = est.columnas.split(",");
    const { data, error } = await db().from(est.vista).select(est.columnas).order("contact_id").range(0, 4999);
    if (error) return new Response(error.message, { status: 500 });
    rows = data ?? [];
    nombre = est.clave;
  } else {
    cols = ["contact_id", "nombre", "canal_contacto"];
    const { data, error } = await aplicar(db().from("v_perfil").select(cols.join(",")), leerCriterios(sp)).order("contact_id").range(0, 4999);
    if (error) return new Response(error.message, { status: 500 });
    rows = data ?? [];
  }

  // Contact detail only for the channel the customer consented to
  const ids = rows.map((r) => r.contact_id);
  const contacto = new Map<number, any>();
  for (let i = 0; i < ids.length; i += 500) {
    const { data } = await db().from("v_perfil").select("contact_id,canal_contacto,email,id_app").in("contact_id", ids.slice(i, i + 500));
    for (const p of data ?? []) contacto.set(p.contact_id, p);
  }
  for (const r of rows) {
    const p = contacto.get(r.contact_id);
    r.canal_contacto = p?.canal_contacto;
    r.dato_contacto = p?.canal_contacto === "Push" ? p?.id_app : p?.canal_contacto === "Email" ? p?.email : "";
  }
  if (!cols.includes("canal_contacto")) cols.push("canal_contacto");
  cols.push("dato_contacto");

  return new Response(csv(rows, cols), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="druni_${nombre}_${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
