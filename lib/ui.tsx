// Small display helpers shared by several screens

export function Consent({ on, label }: { on: number; label: string }) {
  return <span className={`badge ${on === 1 ? "yes" : "no"}`}>{label} {on === 1 ? "✓ yes" : "no"}</span>;
}

const ESTADO_EN: Record<string, string> = {
  "Al día": "Up to date",
  Retrasado: "Late",
  Inactivo: "Inactive",
  "Sin ritmo": "No rhythm yet",
  "Sin compras": "No purchases",
};

export function EstadoBadge({ e }: { e: string }) {
  const cls = e === "Al día" ? "yes" : e === "Retrasado" ? "warn" : e === "Inactivo" ? "bad" : "no";
  return <span className={`badge ${cls}`}>{ESTADO_EN[e] ?? e}</span>;
}
