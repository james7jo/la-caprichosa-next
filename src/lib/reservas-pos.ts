export type OpcionLlegadaRapida = "15m" | "30m" | "1h" | "2h";

const MINUTOS_RAPIDOS: Record<OpcionLlegadaRapida, number> = {
  "15m": 15,
  "30m": 30,
  "1h": 60,
  "2h": 120,
};

export function obtenerFechaHoraInputBolivia(offsetMinutos = 0): {
  horaInput: string;
  isoTimestamp: string;
  etiquetaBo: string;
} {
  const base = new Date(Date.now() + offsetMinutos * 60_000);

  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/La_Paz",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(base);

  const hh = partes.find((p) => p.type === "hour")?.value ?? "00";
  const mm = partes.find((p) => p.type === "minute")?.value ?? "00";

  const etiquetaBo = new Intl.DateTimeFormat("es-BO", {
    timeZone: "America/La_Paz",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(base);

  return {
    horaInput: `${hh}:${mm}`,
    isoTimestamp: base.toISOString(),
    etiquetaBo,
  };
}

export function sumarMinutosAHoraInput(
  minutos: number,
): { horaInput: string; etiquetaBo: string } {
  const info = obtenerFechaHoraInputBolivia(minutos);
  return { horaInput: info.horaInput, etiquetaBo: info.etiquetaBo };
}

export function formatearHoraInputAFormatoBo(horaInput: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(horaInput.trim());
  if (!match) return horaInput.trim();

  const h24 = Math.min(23, Math.max(0, Number(match[1])));
  const min = Math.min(59, Math.max(0, Number(match[2])));

  const periodo = h24 >= 12 ? "p. m." : "a. m.";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const hhStr = String(h12).padStart(2, "0");
  const mmStr = String(min).padStart(2, "0");

  return `${hhStr}:${mmStr} ${periodo}`;
}

export function construirNotaReserva(params: {
  clienteNombre?: string | null;
  horaLlegadaBo: string;
  notaExtra?: string | null;
}): string {
  const cliente = (params.clienteNombre || "Reserva").trim();
  const base = `[RESERVA · Llega ${params.horaLlegadaBo}] Cliente: ${cliente}`;
  const extra = (params.notaExtra || "").trim();
  return extra ? `${base} · ${extra}` : base;
}