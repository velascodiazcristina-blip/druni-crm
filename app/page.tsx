import Link from "next/link";
import { db, fmtInt } from "../lib/supabase";

export const dynamic = "force-dynamic";

async function count(table: string, filter?: (q: any) => any) {
  let q = db().from(table).select("*", { count: "exact", head: true });
  if (filter) q = filter(q);
  const { count, error } = await q;
  if (error) throw new Error(`${table}: ${error.message}`);
  return count ?? 0;
}

export default async function Home() {
  const [contactos, alcanzables, registros, s1, g1, m1] = await Promise.all([
    count("v_perfil"),
    count("v_perfil", (q) => q.eq("alcanzable", true)),
    count("contacto_fuente"),
    count("aud_s1_serum"),
    count("aud_g1_geopush"),
    count("aud_m1_muestras"),
  ]);

  return (
    <>
      <h1>Druni · one customer, one record</h1>
      <p className="sub">
        Online shop, store tills and app unified under one CRM identifier, with consent per channel,
        ready to activate. All customer data is invented.
      </p>

      <div className="cards">
        <div className="card"><div className="n">{fmtInt(registros)}</div><div className="l">source records (online, tills, app)</div></div>
        <div className="card"><div className="n">{fmtInt(contactos)}</div><div className="l">unique customers after identity resolution</div></div>
        <div className="card"><div className="n">{fmtInt(alcanzables)}</div><div className="l">reachable (email or push consent)</div></div>
      </div>

      <h2>Live audiences</h2>
      <div className="cards">
        <div className="card"><div className="n">{fmtInt(s1)}</div><div className="l">S1 · serum about to run out (T-10 to T+7)</div></div>
        <div className="card"><div className="n">{fmtInt(g1)}</div><div className="l">G1 · geo push (push + location consent)</div></div>
        <div className="card"><div className="n">{fmtInt(m1)}</div><div className="l">M1 · sample given in the last 21 days, not yet bought</div></div>
      </div>

      <p style={{ marginTop: 24 }}>
        <Link href="/contactos" className="btn">See contacts</Link>
      </p>
    </>
  );
}
