// Segment rules. A segment is saved as these criteria (JSON), never as a list of people:
// every time it is opened the rule runs again on the current data.

export type Criterios = {
  estado?: string;      // purchase rhythm: Al día / Retrasado / Inactivo / Sin ritmo
  categoria?: string;   // favourite category
  ciudad?: string;
  gasto_min?: string;   // minimum spend in the last 12 months (€)
  canal?: string;       // Email / Push
  maquillaje?: string;  // "nunca" = never bought makeup
  geo?: string;         // "si" = push + location consent
};

export const CAMPOS: (keyof Criterios)[] = ["estado", "categoria", "ciudad", "gasto_min", "canal", "maquillaje", "geo"];

export function leerCriterios(sp: Record<string, string | undefined>): Criterios {
  const c: Criterios = {};
  for (const k of CAMPOS) {
    const v = (sp[k] ?? "").trim();
    if (v) c[k] = v;
  }
  return c;
}

export function describir(c: Criterios): string {
  const p: string[] = [];
  if (c.estado) p.push(`rhythm = ${c.estado}`);
  if (c.categoria) p.push(`favourite category = ${c.categoria}`);
  if (c.ciudad) p.push(`city = ${c.ciudad}`);
  if (c.gasto_min) p.push(`spend 12m ≥ ${c.gasto_min} €`);
  if (c.canal) p.push(`channel = ${c.canal}`);
  if (c.maquillaje === "nunca") p.push("never bought makeup");
  if (c.geo === "si") p.push("geo push possible");
  p.push("has consent (always applied)");
  return p.join(" AND ");
}

// Applies the rule to a query on v_perfil.
// Consent is added HERE, at the bottom of every query: no screen can switch it off.
export function aplicar(q: any, c: Criterios) {
  if (c.estado) q = q.eq("estado_ritmo", c.estado);
  if (c.categoria) q = q.eq("categoria_favorita", c.categoria);
  if (c.ciudad) q = q.eq("ciudad", c.ciudad);
  if (c.gasto_min && !isNaN(Number(c.gasto_min))) q = q.gte("gasto_12m", Number(c.gasto_min));
  if (c.canal) q = q.eq("canal_contacto", c.canal);
  if (c.maquillaje === "nunca") q = q.eq("compra_maquillaje", false);
  if (c.geo === "si") q = q.eq("geo_activable", true);
  return q.eq("alcanzable", true);
}

export function aQuery(c: Criterios): string {
  return new URLSearchParams(c as Record<string, string>).toString();
}

// The three strategies, each a saved rule (database view) with consent already inside
export const ESTRATEGIAS = [
  {
    clave: "s1",
    vista: "aud_s1_serum",
    nombre: "S1 · Serum about to run out (journey)",
    regla: "Last serum bought + product duration falls between 10 days ahead and 7 days ago, and the customer has email or push consent.",
    acciones: "S1-A1 alert at T-10 · S1-A2 reminder at T-3 with one-click repurchase · S1-A3 favourite-brand cross-sell at T0 · S1-A4 last reminder with gift at T+7. Stops when the customer repurchases.",
    columnas: "contact_id,nombre,canal_contacto,producto,fecha_agotamiento_est,ventana",
  },
  {
    clave: "g1",
    vista: "aud_g1_geopush",
    nombre: "G1 · Geo push near a shop",
    regla: "App customers with push AND location consent. A push is sent when they enter the 500 m geofence of a shop, 10–22 h, max one every 72 h, if the target product is in stock.",
    acciones: "G1-A1 up to 500 m: product in stock here · G1-A2 up to 150 m: book an in-store appointment.",
    columnas: "contact_id,nombre,ciudad,tienda_habitual,categoria_favorita,marca_favorita",
  },
  {
    clave: "m1",
    vista: "aud_m1_muestras",
    nombre: "M1 · Active sample",
    regla: "Sample given in store in the last 21 days, full-size product not bought yet, and the customer has email or push consent.",
    acciones: "M1-A1 at D+3 how to use it · M1-A2 at D+10 full-size reminder · M1-A3 at D+21 last call with free shipping.",
    columnas: "contact_id,nombre,canal_contacto,producto_objetivo,fecha_entrega,dias_desde_entrega",
  },
];
