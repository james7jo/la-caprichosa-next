import { createClient } from "@/lib/supabase/client";

export type ItemParaCocina = {
  id: string;
  nombre: string;
  cantidad: number;
  notas?: string | null;
  horaPedido: string;
  recienPedido: boolean;
};

export type ItemReciboCobro = {
  nombre: string;
  cantidad: number;
  subtotal: number;
  notas?: string | null;
};

export type EventoImpresionCocina =
  | {
      tipo: "NUEVA_COMANDA";
      pedidoId: string | null;
      mesaId: string | null;
      mesero: string;
      destino: string;
      entregaA?: string | null;
      horaEnvio: string;
      items: ItemParaCocina[];
    }
  | {
      tipo: "CAMBIO_COMANDA";
      pedidoId: string | null;
      mesaId: string | null;
      mesero: string;
      destino: string;
      entregaA?: string | null;
      tipoCambio: "ANULACION" | "REEMPLAZO";
      itemQuitado: { nombre: string; cantidad: number; notas?: string | null };
      itemNuevo?: {
        nombre: string;
        cantidad: number;
        notas?: string | null;
      } | null;
    }
  | {
      tipo: "RECIBO_COBRO";
      pedidoId: string | null;
      mesaId?: string | null;
      destino: string;
      entregaA?: string | null;
      mesero: string;
      cobradoPor?: string | null;
      metodo: "efectivo" | "qr" | "mixto";
      subtotal: number;
      propina: number;
      total: number;
      montoPagado?: number | null;
      cambio?: number | null;
      nota?: string | null;
      items: ItemReciboCobro[];
    };

export const CANAL_IMPRESION_COCINA = "impresion-cocina-caja";
export const EVENTO_TICKET_COCINA = "ticket_cocina";
export const CLAVE_ESTACION_IMPRESION = "estacion-impresion-activa";

function limpiarTextoImpresion(texto: string): string {
  return texto
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function normalizarComparacion(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function limpiarNotaImpresion(nota?: string | null): string {
  if (!nota) return "";
  return limpiarTextoImpresion(nota)
    .split("|")
    .map((parte) => parte.trim())
    .filter((parte) => parte && !/^\[?\s*pedido por\s*:/i.test(parte))
    .join(" | ");
}

function esPedidoParaLlevar(
  mesaId: string | null | undefined,
  destino: string,
  entrega: string,
): boolean {
  if (!mesaId) return true;
  const texto = `${destino} ${entrega}`.toLowerCase();
  return texto.includes("para llevar") || /\bll-\d+/i.test(texto);
}

function bloqueEntregaHtml(
  entrega: string,
  destino: string,
  llevar: boolean,
): string {
  const iguales =
    normalizarComparacion(entrega) === normalizarComparacion(destino);
  const etiquetaTipo = llevar ? "PARA LLEVAR" : "MESA";
  return `
    <div class="tipo-pedido">${etiquetaTipo}</div>
    <div class="entrega">${escaparHtml(entrega)}</div>
    ${iguales ? "" : `<div class="detalle"><b>Destino:</b> ${escaparHtml(destino)}</div>`}
  `;
}

export function formatearHoraBolivia(isoOrDate: string | Date = new Date()) {
  return new Intl.DateTimeFormat("es-BO", {
    timeZone: "America/La_Paz",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(new Date(isoOrDate));
}

function clavePedidoComandados(pedidoId: string) {
  return `comandados_v2_${pedidoId}`;
}

export function leerCantidadesComandadasPersistentes(
  pedidoId?: string | null,
): Record<string, number> {
  if (!pedidoId || typeof window === "undefined") return {};
  const clave = clavePedidoComandados(pedidoId);
  const acumulado: Record<string, number> = {};

  const mezclarDesde = (storage: Storage | undefined) => {
    if (!storage) return;
    try {
      const raw = storage.getItem(clave);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return;
      for (const [k, v] of Object.entries(parsed)) {
        const cant = Math.max(0, Number(v || 0));
        acumulado[String(k)] = Math.max(acumulado[String(k)] || 0, cant);
      }
    } catch {
      /* ignorar */
    }
  };

  mezclarDesde(window.sessionStorage);
  mezclarDesde(window.localStorage);
  return acumulado;
}

export function guardarCantidadesComandadasPersistentes(
  pedidoId: string | null | undefined,
  cantidades: Record<string, number>,
) {
  if (!pedidoId || typeof window === "undefined") return;
  const clave = clavePedidoComandados(pedidoId);
  const prev = leerCantidadesComandadasPersistentes(pedidoId);
  const combinado: Record<string, number> = { ...prev };

  for (const [k, v] of Object.entries(cantidades)) {
    const cant = Math.max(0, Number(v || 0));
    combinado[String(k)] = Math.max(combinado[String(k)] || 0, cant);
  }

  const serializado = JSON.stringify(combinado);
  try {
    window.sessionStorage.setItem(clave, serializado);
  } catch {
    /* ignorar */
  }
  try {
    window.localStorage.setItem(clave, serializado);
  } catch {
    /* ignorar */
  }
}

export function seleccionarItemsNuevosParaCocina<
  T extends {
    id: string;
    nombre_item: string;
    cantidad: number;
    notas_item?: string | null;
    created_at?: string | null;
  },
>(input: {
  itemsGuardados: T[];
  cantidadesYaComandadas: Record<string, number>;
  horaEnvio: string;
}): ItemParaCocina[] {
  const resultado: ItemParaCocina[] = [];

  for (const it of input.itemsGuardados) {
    const cantTotal = Math.max(0, Number(it.cantidad || 0));
    const cantYaEnviada = Math.max(
      0,
      Number(input.cantidadesYaComandadas[it.id] || 0),
    );
    const deltaNuevo = cantTotal - cantYaEnviada;

    if (deltaNuevo > 0) {
      const horaItem = it.created_at
        ? formatearHoraBolivia(it.created_at)
        : input.horaEnvio;

      resultado.push({
        id: it.id,
        nombre: it.nombre_item,
        cantidad: deltaNuevo,
        notas: it.notas_item ?? null,
        horaPedido: horaItem,
        recienPedido: true,
      });
    }
  }

  return resultado;
}

export function esEstacionImpresionLocalActiva(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(CLAVE_ESTACION_IMPRESION) === "1";
  } catch {
    return false;
  }
}

export async function emitirEventoCocinaACaja(
  evento: EventoImpresionCocina,
): Promise<{ ok: boolean }> {
  if (typeof window === "undefined") return { ok: false };

  const supabase = createClient();
  const canal = supabase.channel(CANAL_IMPRESION_COCINA);

  return new Promise<{ ok: boolean }>((resolve) => {
    let resuelto = false;
    const finalizar = (ok: boolean) => {
      if (resuelto) return;
      resuelto = true;
      clearTimeout(timerSeguridad);
      setTimeout(() => {
        void supabase.removeChannel(canal);
        resolve({ ok });
      }, 250);
    };

    const timerSeguridad = setTimeout(() => finalizar(false), 5000);

    canal.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        canal
          .send({
            type: "broadcast",
            event: EVENTO_TICKET_COCINA,
            payload: evento,
          })
          .then(() => finalizar(true))
          .catch(() => finalizar(false));
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        finalizar(false);
      }
    });
  });
}

function imprimirHtmlTicket(titulo: string, htmlCuerpo: string) {
  if (typeof window === "undefined") return;

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(`<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>${escaparHtml(titulo)}</title>
  <style>
    @page {
      size: 72.1mm auto;
      margin: 0;
    }
    * {
      box-sizing: border-box;
    }
    body {
      font-family: "Arial Narrow", Arial, Helvetica, sans-serif;
      font-size: 15px;
      line-height: 1.15;
      color: #000;
      margin: 0;
      padding: 1px 2px 2px;
      width: 72mm;
      max-width: 72.1mm;
      overflow-x: hidden;
    }
    h2 {
      font-size: 18px;
      font-weight: 900;
      text-align: center;
      margin: 0 0 2px;
      padding-bottom: 2px;
      border-bottom: 2px solid #000;
    }
    .mesero-banner {
      font-size: 19px;
      font-weight: 900;
      text-transform: uppercase;
      text-align: center;
      margin: 2px 0;
      padding: 2px 3px;
      border: 2px solid #000;
      background: #e5e5e5;
      word-break: break-word;
    }
    .tipo-pedido {
      font-size: 15px;
      font-weight: 900;
      text-align: center;
      text-transform: uppercase;
      margin: 2px 0;
      padding: 1px 3px;
      border: 1.5px solid #000;
    }
    .entrega {
      font-size: 17px;
      font-weight: 900;
      margin: 2px 0;
      padding: 2px 3px;
      border: 2px solid #000;
      word-break: break-word;
    }
    .meta {
      margin-bottom: 2px;
      padding-bottom: 2px;
      border-bottom: 2px dashed #000;
    }
    .detalle {
      font-size: 13px;
      font-weight: 700;
      margin-top: 1px;
      word-break: break-word;
    }
    .item {
      margin: 2px 0;
      padding-bottom: 2px;
      border-bottom: 1.5px dashed #000;
    }
    .item-top {
      font-weight: 900;
      font-size: 18px;
      line-height: 1.12;
      word-break: break-word;
    }
    .badge-nuevo {
      font-size: 13px;
      font-weight: 900;
    }
    .sub {
      font-size: 13px;
      font-weight: 700;
      margin-top: 1px;
      word-break: break-word;
    }
    .totales {
      font-size: 14px;
      font-weight: 800;
      margin-top: 2px;
      padding-top: 2px;
      border-top: 2px solid #000;
    }
    .total-final {
      font-size: 20px;
      font-weight: 900;
      margin-top: 2px;
    }
    .alerta {
      font-weight: 900;
      font-size: 15px;
      border: 2px solid #000;
      padding: 2px;
      margin-bottom: 2px;
      text-align: center;
      text-transform: uppercase;
    }
  </style>
</head>
<body>
  ${htmlCuerpo}
</body>
</html>`);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 1500);
    }
  }, 150);
}

export async function enviarComandaCocina(payload: {
  pedidoId: string | null;
  mesaId: string | null;
  mesero: string;
  destino: string;
  entregaA?: string | null;
  horaEnvio: string;
  items: ItemParaCocina[];
  soloRemoto?: boolean;
}): Promise<{ ok: boolean }> {
  if (!payload.items.length) {
    return { ok: false };
  }

  const meseroLimpio = limpiarTextoImpresion(payload.mesero);
  const destinoLimpio = limpiarTextoImpresion(payload.destino);
  const entregaLimpia = payload.entregaA
    ? limpiarTextoImpresion(payload.entregaA)
    : destinoLimpio;
  const llevar = esPedidoParaLlevar(
    payload.mesaId,
    destinoLimpio,
    entregaLimpia,
  );

  if (payload.soloRemoto || !esEstacionImpresionLocalActiva()) {
    return emitirEventoCocinaACaja({
      tipo: "NUEVA_COMANDA",
      pedidoId: payload.pedidoId,
      mesaId: payload.mesaId,
      mesero: meseroLimpio,
      destino: destinoLimpio,
      entregaA: entregaLimpia,
      horaEnvio: payload.horaEnvio,
      items: payload.items.map((it) => ({
        ...it,
        notas: limpiarNotaImpresion(it.notas) || null,
      })),
    });
  }

  const itemsHtml = payload.items
    .map((it) => {
      const nombreLimpio = limpiarTextoImpresion(it.nombre);
      const notaLimpia = limpiarNotaImpresion(it.notas);
      return `
        <div class="item">
          <div class="item-top">${it.cantidad}x ${escaparHtml(nombreLimpio)} ${it.recienPedido ? `<span class="badge-nuevo">[NUEVO]</span>` : ""}</div>
          <div class="sub">Hora: ${escaparHtml(it.horaPedido)}</div>
          ${notaLimpia ? `<div class="sub">Nota: ${escaparHtml(notaLimpia)}</div>` : ""}
        </div>
      `;
    })
    .join("");

  imprimirHtmlTicket(
    "Comanda de Cocina",
    `
      <h2>COMANDA COCINA</h2>
      <div class="mesero-banner">${escaparHtml(meseroLimpio)}</div>
      <div class="meta">
        ${bloqueEntregaHtml(entregaLimpia, destinoLimpio, llevar)}
        <div class="detalle"><b>Hora:</b> ${escaparHtml(payload.horaEnvio)}</div>
      </div>
      ${itemsHtml}
    `,
  );

  return { ok: true };
}

export async function enviarCambioOAnulacionCocina(payload: {
  pedidoId: string | null;
  mesaId: string | null;
  mesero: string;
  destino: string;
  entregaA?: string | null;
  tipoCambio: "ANULACION" | "REEMPLAZO";
  itemQuitado: { nombre: string; cantidad: number; notas?: string | null };
  itemNuevo?: { nombre: string; cantidad: number; notas?: string | null } | null;
  soloRemoto?: boolean;
}): Promise<{ ok: boolean }> {
  const horaEvento = formatearHoraBolivia(new Date());
  const meseroLimpio = limpiarTextoImpresion(payload.mesero);
  const destinoLimpio = limpiarTextoImpresion(payload.destino);
  const entregaLimpia = payload.entregaA
    ? limpiarTextoImpresion(payload.entregaA)
    : destinoLimpio;
  const llevar = esPedidoParaLlevar(
    payload.mesaId,
    destinoLimpio,
    entregaLimpia,
  );
  const nombreQuitado = limpiarTextoImpresion(payload.itemQuitado.nombre);
  const notaQuitado = limpiarNotaImpresion(payload.itemQuitado.notas);

  if (payload.soloRemoto || !esEstacionImpresionLocalActiva()) {
    return emitirEventoCocinaACaja({
      tipo: "CAMBIO_COMANDA",
      pedidoId: payload.pedidoId,
      mesaId: payload.mesaId,
      mesero: meseroLimpio,
      destino: destinoLimpio,
      entregaA: entregaLimpia,
      tipoCambio: payload.tipoCambio,
      itemQuitado: {
        nombre: nombreQuitado,
        cantidad: payload.itemQuitado.cantidad,
        notas: notaQuitado || null,
      },
      itemNuevo: payload.itemNuevo
        ? {
            nombre: limpiarTextoImpresion(payload.itemNuevo.nombre),
            cantidad: payload.itemNuevo.cantidad,
            notas: limpiarNotaImpresion(payload.itemNuevo.notas) || null,
          }
        : null,
    });
  }

  let reemplazoHtml = "";
  if (payload.tipoCambio === "REEMPLAZO" && payload.itemNuevo) {
    const nombreNuevo = limpiarTextoImpresion(payload.itemNuevo.nombre);
    const notaNuevo = limpiarNotaImpresion(payload.itemNuevo.notas);
    reemplazoHtml = `
      <div class="item">
        <div class="item-top">REEMPLAZO: ${payload.itemNuevo.cantidad}x ${escaparHtml(nombreNuevo)}</div>
        <div class="sub">PREPARAR · ${escaparHtml(horaEvento)}</div>
        ${notaNuevo ? `<div class="sub">Nota: ${escaparHtml(notaNuevo)}</div>` : ""}
      </div>
    `;
  }

  imprimirHtmlTicket(
    "Cambio en Comanda",
    `
      <div class="alerta">NO PREPARAR ANULADO</div>
      <div class="mesero-banner">${escaparHtml(meseroLimpio)}</div>
      <div class="meta">
        ${bloqueEntregaHtml(entregaLimpia, destinoLimpio, llevar)}
        <div class="detalle"><b>Hora:</b> ${escaparHtml(horaEvento)}</div>
      </div>
      <div class="item">
        <div class="item-top">ANULAR: ${payload.itemQuitado.cantidad}x ${escaparHtml(nombreQuitado)}</div>
        <div class="sub">CANCELADO DENTRO DE 3 MIN</div>
        ${notaQuitado ? `<div class="sub">Nota: ${escaparHtml(notaQuitado)}</div>` : ""}
      </div>
      ${reemplazoHtml}
    `,
  );

  return { ok: true };
}

export async function imprimirReciboEnEstacion(payload: {
  pedidoId: string | null;
  mesaId?: string | null;
  destino: string;
  entregaA?: string | null;
  mesero: string;
  cobradoPor?: string | null;
  metodo: "efectivo" | "qr" | "mixto";
  subtotal: number;
  propina: number;
  total: number;
  montoPagado?: number | null;
  cambio?: number | null;
  nota?: string | null;
  items: ItemReciboCobro[];
  soloRemoto?: boolean;
}): Promise<{ ok: boolean }> {
  const meseroLimpio = limpiarTextoImpresion(payload.mesero);
  const cobradorLimpio = limpiarTextoImpresion(
    payload.cobradoPor || payload.mesero,
  );
  const destinoLimpio = limpiarTextoImpresion(payload.destino);
  const entregaLimpia = payload.entregaA
    ? limpiarTextoImpresion(payload.entregaA)
    : destinoLimpio;
  const llevar = esPedidoParaLlevar(
    payload.mesaId ?? null,
    destinoLimpio,
    entregaLimpia,
  );
  const notaLimpia = payload.nota ? limpiarTextoImpresion(payload.nota) : "";

  if (payload.soloRemoto || !esEstacionImpresionLocalActiva()) {
    return emitirEventoCocinaACaja({
      tipo: "RECIBO_COBRO",
      pedidoId: payload.pedidoId,
      mesaId: payload.mesaId ?? null,
      destino: destinoLimpio,
      entregaA: entregaLimpia,
      mesero: meseroLimpio,
      cobradoPor: cobradorLimpio,
      metodo: payload.metodo,
      subtotal: Number(payload.subtotal || 0),
      propina: Number(payload.propina || 0),
      total: Number(payload.total || 0),
      montoPagado: payload.montoPagado ?? null,
      cambio: payload.cambio ?? null,
      nota: notaLimpia || null,
      items: payload.items,
    });
  }

  const itemsHtml = payload.items
    .map((it) => {
      const nombreLimpio = limpiarTextoImpresion(it.nombre);
      return `
        <div class="item">
          <div class="item-top">${it.cantidad}x ${escaparHtml(nombreLimpio)}</div>
          <div class="sub">Bs ${Number(it.subtotal || 0).toFixed(2)}</div>
        </div>
      `;
    })
    .join("");

  imprimirHtmlTicket(
    "Recibo de Pedido",
    `
      <h2>RECIBO</h2>
      <div class="mesero-banner">COBRO: ${escaparHtml(cobradorLimpio)}</div>
      <div class="meta">
        ${bloqueEntregaHtml(entregaLimpia, destinoLimpio, llevar)}
        <div class="detalle"><b>Atendió:</b> ${escaparHtml(meseroLimpio)}</div>
        <div class="detalle"><b>Pago:</b> ${escaparHtml(payload.metodo.toUpperCase())} · ${escaparHtml(formatearHoraBolivia(new Date()))}</div>
      </div>
      ${itemsHtml}
      <div class="totales">
        <div class="detalle">Subtotal: Bs ${Number(payload.subtotal || 0).toFixed(2)}</div>
        <div class="detalle">Propina: Bs ${Number(payload.propina || 0).toFixed(2)}</div>
        <div class="total-final">TOTAL: Bs ${Number(payload.total || 0).toFixed(2)}</div>
        ${
          payload.montoPagado != null
            ? `<div class="detalle">Pagado: Bs ${Number(payload.montoPagado).toFixed(2)}</div>`
            : ""
        }
        ${
          payload.cambio != null
            ? `<div class="detalle">Cambio: Bs ${Number(payload.cambio).toFixed(2)}</div>`
            : ""
        }
        ${notaLimpia ? `<div class="sub">Detalle: ${escaparHtml(notaLimpia)}</div>` : ""}
      </div>
    `,
  );

  return { ok: true };
}