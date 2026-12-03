"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  CANAL_IMPRESION_COCINA,
  enviarCambioOAnulacionCocina,
  enviarComandaCocina,
  EVENTO_TICKET_COCINA,
  formatearHoraBolivia,
  imprimirReciboEnEstacion,
  type EventoImpresionCocina,
  type ItemParaCocina,
  type ItemReciboCobro,
} from "@/lib/print/comanda-cocina";

type ComandaDia = {
  id: string;
  pedidoId: string | null;
  mesaId: string | null;
  esLlevar: boolean;
  esReserva?: boolean;
  destino: string;
  mesero: string;
  cobradoPor?: string | null;
  horaEnvio: string;
  createdAtMs: number;
  tipo: "NUEVA_COMANDA" | "CAMBIO_COMANDA" | "RECIBO_COBRO";
  items: ItemParaCocina[];
  tipoCambio?: "ANULACION" | "REEMPLAZO";
  itemQuitado?: { nombre: string; cantidad: number; notas?: string | null };
  itemNuevo?: {
    nombre: string;
    cantidad: number;
    notas?: string | null;
  } | null;
  recibo?: {
    metodo: "efectivo" | "qr" | "mixto";
    subtotal: number;
    propina: number;
    total: number;
    montoPagado?: number | null;
    cambio?: number | null;
    nota?: string | null;
    items: ItemReciboCobro[];
  };
};

const VENTANA_AGRUPACION_MS = 30_000;

function obtenerClaveDiaBolivia(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/La_Paz",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function obtenerRangoUtcHoyBolivia(date: Date = new Date()): {
  inicioIso: string;
  finIso: string;
} {
  const dia = obtenerClaveDiaBolivia(date);
  const inicio = new Date(`${dia}T00:00:00.000-04:00`);
  const fin = new Date(`${dia}T23:59:59.999-04:00`);
  return {
    inicioIso: inicio.toISOString(),
    finIso: fin.toISOString(),
  };
}

function detectarSiEsLlevar(
  textoDestino: string,
  mesaId?: string | null,
): boolean {
  if (!mesaId) return true;
  const t = textoDestino.toLowerCase();
  return t.includes("llevar") || /\bll-\d+\b/i.test(textoDestino);
}

<<<<<<< HEAD
function detectarSiEsReserva(
  textoDestino: string,
  notas?: string | null,
  items?: { nombre?: string; notas?: string | null }[],
): boolean {
  const combinado = [
    textoDestino || "",
    notas || "",
    ...(items ?? []).map((i) => `${i.nombre || ""} ${i.notas || ""}`),
  ]
    .join(" ")
    .toLowerCase();
  return combinado.includes("reserva");
}

function claveVentanaEnvio(iso?: string | null): string {
  if (!iso) return "sin-hora";
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "sin-hora";
  return String(Math.floor(ms / 20_000));
=======
function fusionarComandasMismaTanda(lista: ComandaDia[]): ComandaDia[] {
  const ordenadas = [...lista].sort((a, b) => a.createdAtMs - b.createdAtMs);
  const resultado: ComandaDia[] = [];

  for (const actual of ordenadas) {
    if (actual.tipo !== "NUEVA_COMANDA") {
      resultado.push(actual);
      continue;
    }

    const idxExistente = resultado.findIndex((prev) => {
      if (prev.tipo !== "NUEVA_COMANDA") return false;
      const mismoPedido =
        Boolean(prev.pedidoId && actual.pedidoId) &&
        prev.pedidoId === actual.pedidoId;
      const mismoDestinoYMesero =
        prev.destino.trim().toLowerCase() ===
          actual.destino.trim().toLowerCase() &&
        prev.mesero.trim().toLowerCase() === actual.mesero.trim().toLowerCase();

      if (!mismoPedido && !mismoDestinoYMesero) return false;
      return (
        Math.abs(actual.createdAtMs - prev.createdAtMs) <= VENTANA_AGRUPACION_MS
      );
    });

    if (idxExistente === -1) {
      resultado.push({ ...actual, items: [...actual.items] });
    } else {
      const base = resultado[idxExistente];
      const itemsCombinados = [...base.items];

      for (const itNuevo of actual.items) {
        const yaEsta = itemsCombinados.some(
          (itBase) =>
            itBase.id === itNuevo.id ||
            (itBase.nombre === itNuevo.nombre &&
              itBase.horaPedido === itNuevo.horaPedido &&
              (itBase.notas || "") === (itNuevo.notas || "")),
        );
        if (!yaEsta) {
          itemsCombinados.push(itNuevo);
        }
      }

      const maxMs = Math.max(base.createdAtMs, actual.createdAtMs);
      resultado[idxExistente] = {
        ...base,
        createdAtMs: maxMs,
        horaEnvio: formatearHoraBolivia(new Date(maxMs)),
        items: itemsCombinados,
      };
    }
  }

  return resultado.sort((a, b) => b.createdAtMs - a.createdAtMs);
>>>>>>> 7efc8b8981866ec6a473c21a77ce757b8ae1f1a5
}

export default function EstacionImpresionPage() {
  const [comandasDia, setComandasDia] = useState<ComandaDia[]>([]);
  const [cargando, setCargando] = useState(true);
  const [imprimiendoId, setImprimiendoId] = useState<string | null>(null);
  const procesadosRef = useRef<Set<string>>(new Set());

  const supabase = useMemo(() => createClient(), []);

  const cargarComandasHoyDesdeBD = useCallback(async () => {
    setCargando(true);
    try {
      const { inicioIso, finIso } = obtenerRangoUtcHoyBolivia(new Date());

      const [
        { data: pedidosData },
        { data: mesasData },
        { data: perfilesData },
        { data: cobrosData },
      ] = await Promise.all([
        supabase
          .from("pedidos")
          .select(
            "id, mesa_id, mesero_id, cliente_nombre, origen, estado, total, notas, created_at",
          )
          .gte("created_at", inicioIso)
          .lte("created_at", finIso)
          .neq("estado", "cancelado")
          .order("created_at", { ascending: false }),
        supabase.from("mesas").select("id, numero, nombre"),
        supabase.from("profiles").select("id, nombre"),
        supabase
          .from("cobros")
          .select(
            "id, pedido_id, mesero_id, registrado_por, validado_por, metodo, monto, propina, created_at",
          )
          .gte("created_at", inicioIso)
          .lte("created_at", finIso)
          .order("created_at", { ascending: false }),
      ]);

      const pedidos = pedidosData ?? [];
      const cobros = cobrosData ?? [];

      if (pedidos.length === 0 && cobros.length === 0) {
        setComandasDia([]);
        return;
      }

      const idsDesdeCobros = cobros.map((c) => c.pedido_id).filter(Boolean);
      const pedidoIds = Array.from(
        new Set([...pedidos.map((p) => p.id), ...idsDesdeCobros]),
      );

      let pedidosCompletos = pedidos;
      if (idsDesdeCobros.length > 0) {
        const faltantes = idsDesdeCobros.filter(
          (id) => !pedidos.some((p) => p.id === id),
        );
        if (faltantes.length > 0) {
          const { data: extraPeds } = await supabase
            .from("pedidos")
            .select(
              "id, mesa_id, mesero_id, cliente_nombre, origen, estado, total, notas, created_at",
            )
            .in("id", faltantes);
          pedidosCompletos = [...pedidos, ...(extraPeds ?? [])];
        }
      }

      const { data: detallesData } =
        pedidoIds.length > 0
          ? await supabase
              .from("detalle_pedidos")
              .select(
                "id, pedido_id, nombre_item, cantidad, subtotal, notas_item, created_at",
              )
              .in("pedido_id", pedidoIds)
              .order("created_at", { ascending: true })
          : { data: [] };

      const mapaMesas = new Map<string, string>();
      for (const m of mesasData ?? []) {
        mapaMesas.set(m.id, m.nombre || `Mesa ${m.numero}`);
      }

      const mapaMeseros = new Map<string, string>();
      for (const pr of perfilesData ?? []) {
        if (pr.nombre) mapaMeseros.set(pr.id, pr.nombre);
      }

      const pedidosById = new Map(pedidosCompletos.map((p) => [p.id, p]));

      const reciboItemsPorPedido = new Map<string, ItemReciboCobro[]>();
      const detallesPorPedido = new Map<
        string,
        {
          id: string;
          nombre: string;
          cantidad: number;
          notas: string | null;
          horaPedido: string;
          creadoMs: number;
          recienPedido: boolean;
        }[]
      >();

      for (const d of detallesData ?? []) {
        const p = pedidosById.get(d.pedido_id);
        if (!p) continue;

        const listaRec = reciboItemsPorPedido.get(d.pedido_id) ?? [];
        listaRec.push({
          nombre: d.nombre_item || "Ítem",
          cantidad: Number(d.cantidad || 1),
          subtotal: Number(d.subtotal || 0),
          notas: d.notas_item ?? null,
        });
        reciboItemsPorPedido.set(d.pedido_id, listaRec);

        const creadoMs = d.created_at
          ? new Date(d.created_at).getTime()
          : p.created_at
            ? new Date(p.created_at).getTime()
            : Date.now();
        const horaItem = formatearHoraBolivia(new Date(creadoMs));

        const listaDet = detallesPorPedido.get(d.pedido_id) ?? [];
        listaDet.push({
          id: d.id,
          nombre: d.nombre_item || "Ítem",
          cantidad: Number(d.cantidad || 1),
          notas: d.notas_item ?? null,
          horaPedido: horaItem,
          creadoMs,
          recienPedido: false,
        });
        detallesPorPedido.set(d.pedido_id, listaDet);
      }

      const construidas: ComandaDia[] = [];

      for (const [pid, listaDet] of detallesPorPedido.entries()) {
        const p = pedidosById.get(pid);
        if (!p || listaDet.length === 0) continue;

        const ordenados = [...listaDet].sort((a, b) => a.creadoMs - b.creadoMs);
        const gruposTanda: {
          inicioMs: number;
          finMs: number;
          items: ItemParaCocina[];
        }[] = [];

        for (const item of ordenados) {
          const ultimoGrupo = gruposTanda[gruposTanda.length - 1];
          if (
            !ultimoGrupo ||
            item.creadoMs - ultimoGrupo.inicioMs > VENTANA_AGRUPACION_MS
          ) {
            gruposTanda.push({
              inicioMs: item.creadoMs,
              finMs: item.creadoMs,
              items: [
                {
                  id: item.id,
                  nombre: item.nombre,
                  cantidad: item.cantidad,
                  notas: item.notas,
                  horaPedido: item.horaPedido,
                  recienPedido: item.recienPedido,
                },
              ],
            });
          } else {
            ultimoGrupo.finMs = Math.max(ultimoGrupo.finMs, item.creadoMs);
            ultimoGrupo.items.push({
              id: item.id,
              nombre: item.nombre,
              cantidad: item.cantidad,
              notas: item.notas,
              horaPedido: item.horaPedido,
              recienPedido: item.recienPedido,
            });
          }
        }

        const nombreMesa = p.mesa_id
          ? mapaMesas.get(p.mesa_id) || "Mesa"
          : null;
<<<<<<< HEAD

        const tieneItemLlevar = grp.items.some((it) =>
          String(it.notas || "")
            .toLowerCase()
            .includes("para llevar"),
        );

        const esLlevar =
          p.origen === "llevar" ||
          (!p.mesa_id && p.origen !== "reserva") ||
          tieneItemLlevar;
        const esReserva = detectarSiEsReserva(
          nombreMesa || p.cliente_nombre || "",
          p.notas,
          grp.items,
        );

        let destino = "Mesa";
        if (esReserva && nombreMesa) {
          destino = `RESERVA · ${nombreMesa}${p.cliente_nombre && p.cliente_nombre !== "Reserva" ? ` (${p.cliente_nombre})` : ""}`;
        } else if (esReserva) {
          destino = `RESERVA · ${p.cliente_nombre || "Para recoger"}`;
        } else if (nombreMesa && tieneItemLlevar) {
          destino = `${nombreMesa} · Para llevar${p.cliente_nombre ? ` (${p.cliente_nombre})` : ""}`;
        } else if (esLlevar) {
          destino = p.cliente_nombre || "Para llevar";
        } else if (nombreMesa) {
          destino = nombreMesa;
        }

=======
>>>>>>> 7efc8b8981866ec6a473c21a77ce757b8ae1f1a5
        const mesero = p.mesero_id
          ? mapaMeseros.get(p.mesero_id) || "Personal"
          : "Personal";

<<<<<<< HEAD
        construidas.push({
          id: `bd-${claveGrupo}`,
          pedidoId: p.id,
          mesaId: p.mesa_id ?? null,
          esLlevar,
          esReserva,
          destino,
          mesero,
          horaEnvio,
          createdAtMs: grp.createdAtMs,
          tipo: "NUEVA_COMANDA",
          items: grp.items,
=======
        gruposTanda.forEach((grp, idx) => {
          const tieneItemLlevar = grp.items.some((it) =>
            String(it.notas || "")
              .toLowerCase()
              .includes("para llevar"),
          );
          const esLlevar =
            p.origen === "llevar" || !p.mesa_id || tieneItemLlevar;

          let destino = "Mesa";
          if (nombreMesa && tieneItemLlevar) {
            destino = `${nombreMesa} · Para llevar${p.cliente_nombre ? ` (${p.cliente_nombre})` : ""}`;
          } else if (esLlevar) {
            destino = p.cliente_nombre || "Para llevar";
          } else if (nombreMesa) {
            destino = nombreMesa;
          }

          construidas.push({
            id: `bd-${pid}-${idx}-${grp.inicioMs}`,
            pedidoId: p.id,
            mesaId: p.mesa_id ?? null,
            esLlevar,
            destino,
            mesero,
            horaEnvio: formatearHoraBolivia(new Date(grp.finMs)),
            createdAtMs: grp.finMs,
            tipo: "NUEVA_COMANDA",
            items: grp.items,
          });
>>>>>>> 7efc8b8981866ec6a473c21a77ce757b8ae1f1a5
        });
      }

      const cobrosPorPedido = new Map<string, typeof cobros>();
      for (const cb of cobros) {
        const arr = cobrosPorPedido.get(cb.pedido_id) ?? [];
        arr.push(cb);
        cobrosPorPedido.set(cb.pedido_id, arr);
      }

      for (const [pid, listaCobros] of cobrosPorPedido.entries()) {
        const p = pedidosById.get(pid);
        const primero = listaCobros[0];
        const creadoMs = primero?.created_at
          ? new Date(primero.created_at).getTime()
          : Date.now();
        const nombreMesa = p?.mesa_id
          ? mapaMesas.get(p.mesa_id) || "Mesa"
          : null;
        const esLlevar = p ? p.origen === "llevar" || !p.mesa_id : true;
        const destino = esLlevar
          ? p?.cliente_nombre || "Para llevar"
          : nombreMesa || "Mesa";

        const metodosUnicos = Array.from(
          new Set(listaCobros.map((x) => String(x.metodo || "efectivo"))),
        );
        const metodoFinal: "efectivo" | "qr" | "mixto" =
          metodosUnicos.length > 1
            ? "mixto"
            : metodosUnicos[0] === "qr"
              ? "qr"
              : "efectivo";

        const montoTotalCobrado = listaCobros.reduce(
          (s, x) => s + Number(x.monto || 0),
          0,
        );
        const propinaTotal = listaCobros.reduce(
          (s, x) => s + Number(x.propina || 0),
          0,
        );
        const subtotalRec = Math.max(0, montoTotalCobrado - propinaTotal);
        const itemsRec = reciboItemsPorPedido.get(pid) ?? [];

        const meseroId = p?.mesero_id || primero?.mesero_id || "";
        const mesero = meseroId
          ? mapaMeseros.get(meseroId) || "Personal"
          : "Personal";

        const cobradorId =
          primero?.registrado_por || primero?.validado_por || meseroId || "";
        const cobradoPor = cobradorId
          ? mapaMeseros.get(cobradorId) || mesero
          : mesero;

        construidas.push({
          id: `bd-rec-${pid}`,
          pedidoId: pid,
          mesaId: p?.mesa_id ?? null,
          esLlevar,
          destino,
          mesero,
          cobradoPor,
          horaEnvio: formatearHoraBolivia(new Date(creadoMs)),
          createdAtMs: creadoMs,
          tipo: "RECIBO_COBRO",
          items: [],
          recibo: {
            metodo: metodoFinal,
            subtotal: subtotalRec,
            propina: propinaTotal,
            total: montoTotalCobrado,
            nota: p?.notas ?? null,
            items: itemsRec,
          },
        });
      }

      setComandasDia(fusionarComandasMismaTanda(construidas));
    } finally {
      setCargando(false);
    }
  }, [supabase]);

  useEffect(() => {
    void cargarComandasHoyDesdeBD();
  }, [cargarComandasHoyDesdeBD]);

  const ejecutarImpresionComanda = useCallback(async (comanda: ComandaDia) => {
    setImprimiendoId(comanda.id);
    try {
      const destinoEtiqueta =
        comanda.esLlevar && !comanda.destino.toLowerCase().includes("llevar")
          ? `[PARA LLEVAR] ${comanda.destino}`
          : comanda.destino;

      if (comanda.tipo === "NUEVA_COMANDA") {
        await enviarComandaCocina({
          pedidoId: comanda.pedidoId,
          mesaId: comanda.mesaId,
          mesero: comanda.mesero,
          destino: destinoEtiqueta,
          entregaA: destinoEtiqueta,
          horaEnvio: comanda.horaEnvio,
          items: comanda.items,
          soloRemoto: false,
        });
      } else if (comanda.tipo === "CAMBIO_COMANDA" && comanda.itemQuitado) {
        await enviarCambioOAnulacionCocina({
          pedidoId: comanda.pedidoId,
          mesaId: comanda.mesaId,
          mesero: comanda.mesero,
          destino: destinoEtiqueta,
          entregaA: destinoEtiqueta,
          tipoCambio: comanda.tipoCambio || "ANULACION",
          itemQuitado: comanda.itemQuitado,
          itemNuevo: comanda.itemNuevo ?? null,
          soloRemoto: false,
        });
      } else if (comanda.tipo === "RECIBO_COBRO" && comanda.recibo) {
        await imprimirReciboEnEstacion({
          pedidoId: comanda.pedidoId,
          mesaId: comanda.mesaId,
          destino: destinoEtiqueta,
          entregaA: destinoEtiqueta,
          mesero: comanda.mesero,
          cobradoPor: comanda.cobradoPor || comanda.mesero,
          metodo: comanda.recibo.metodo,
          subtotal: comanda.recibo.subtotal,
          propina: comanda.recibo.propina,
          total: comanda.recibo.total,
          montoPagado: comanda.recibo.montoPagado ?? null,
          cambio: comanda.recibo.cambio ?? null,
          nota: comanda.recibo.nota ?? null,
          items: comanda.recibo.items,
          soloRemoto: false,
        });
      }
    } finally {
      setTimeout(() => {
        setImprimiendoId((actual) => (actual === comanda.id ? null : actual));
      }, 600);
    }
  }, []);

  useEffect(() => {
    const canal = supabase
      .channel(CANAL_IMPRESION_COCINA, {
        config: { broadcast: { self: true } },
      })
      .on("broadcast", { event: EVENTO_TICKET_COCINA }, async ({ payload }) => {
        const evento = payload as EventoImpresionCocina | undefined;
        if (!evento || !evento.tipo) return;

        let huella = "";
        if (evento.tipo === "NUEVA_COMANDA") {
          const listaItems = Array.isArray(evento.items) ? evento.items : [];
          huella = `N:${evento.pedidoId ?? ""}:${evento.horaEnvio}:${listaItems
            .map((i) => `${i.nombre}-${i.cantidad}`)
            .join(",")}`;
        } else if (evento.tipo === "CAMBIO_COMANDA") {
          const quitadoNombre = evento.itemQuitado?.nombre ?? "";
          const quitadoCant = evento.itemQuitado?.cantidad ?? 0;
          huella = `C:${evento.pedidoId ?? ""}:${evento.tipoCambio ?? ""}:${quitadoNombre}:${quitadoCant}`;
        } else if (evento.tipo === "RECIBO_COBRO") {
          huella = `R:${evento.pedidoId ?? ""}:${evento.metodo}:${evento.total}`;
        } else {
          return;
        }

        if (procesadosRef.current.has(huella)) return;
        procesadosRef.current.add(huella);
        setTimeout(() => procesadosRef.current.delete(huella), 4000);

        const ahoraMs = Date.now();
        const esLlevar = detectarSiEsLlevar(
          evento.destino || "",
          "mesaId" in evento ? (evento.mesaId ?? null) : null,
        );

        let nuevaEntrada: ComandaDia | null = null;

        if (evento.tipo === "NUEVA_COMANDA") {
          const itemsArr = Array.isArray(evento.items) ? evento.items : [];
          nuevaEntrada = {
            id: `rt-${ahoraMs}-${Math.random().toString(36).slice(2, 7)}`,
            pedidoId: evento.pedidoId ?? null,
            mesaId: evento.mesaId ?? null,
            esLlevar,
            esReserva: detectarSiEsReserva(
              evento.destino || "",
              evento.entregaA || null,
              itemsArr,
            ),
            destino: evento.destino || "Comanda",
            mesero: evento.mesero || "Personal",
            horaEnvio:
              evento.horaEnvio || formatearHoraBolivia(new Date(ahoraMs)),
            createdAtMs: ahoraMs,
            tipo: "NUEVA_COMANDA",
            items: itemsArr,
          };
        } else if (evento.tipo === "CAMBIO_COMANDA" && evento.itemQuitado) {
          nuevaEntrada = {
            id: `rt-${ahoraMs}-${Math.random().toString(36).slice(2, 7)}`,
            pedidoId: evento.pedidoId ?? null,
            mesaId: evento.mesaId ?? null,
            esLlevar,
            destino: evento.destino || "Comanda",
            mesero: evento.mesero || "Personal",
            horaEnvio: formatearHoraBolivia(new Date(ahoraMs)),
            createdAtMs: ahoraMs,
            tipo: "CAMBIO_COMANDA",
            items: [],
            tipoCambio: evento.tipoCambio || "ANULACION",
            itemQuitado: evento.itemQuitado,
            itemNuevo: evento.itemNuevo ?? null,
          };
        } else if (evento.tipo === "RECIBO_COBRO") {
          const meseroNom = evento.mesero || "Personal";
          const cobradorNom = evento.cobradoPor || meseroNom;

          nuevaEntrada = {
            id: `rt-rec-${ahoraMs}-${Math.random().toString(36).slice(2, 7)}`,
            pedidoId: evento.pedidoId ?? null,
            mesaId: evento.mesaId ?? null,
            esLlevar,
            destino: evento.destino || "Recibo",
            mesero: meseroNom,
            cobradoPor: cobradorNom,
            horaEnvio: formatearHoraBolivia(new Date(ahoraMs)),
            createdAtMs: ahoraMs,
            tipo: "RECIBO_COBRO",
            items: [],
            recibo: {
              metodo: evento.metodo,
              subtotal: Number(evento.subtotal || 0),
              propina: Number(evento.propina || 0),
              total: Number(evento.total || 0),
              montoPagado: evento.montoPagado ?? null,
              cambio: evento.cambio ?? null,
              nota: evento.nota ?? null,
              items: Array.isArray(evento.items) ? evento.items : [],
            },
          };
        }

        if (!nuevaEntrada) return;

        setComandasDia((prev) =>
          fusionarComandasMismaTanda([nuevaEntrada!, ...prev]),
        );

<<<<<<< HEAD
        if (activa && !esReciboConRelevo) {
          await ejecutarImpresionComanda(nuevaEntrada);
        }

=======
>>>>>>> 7efc8b8981866ec6a473c21a77ce757b8ae1f1a5
        if (evento.tipo !== "RECIBO_COBRO") {
          setTimeout(() => {
            void cargarComandasHoyDesdeBD();
          }, 400);
        }
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "pedidos" },
        () => {
          void cargarComandasHoyDesdeBD();
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "detalle_pedidos" },
        () => {
          void cargarComandasHoyDesdeBD();
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "cobros" },
        () => {
          void cargarComandasHoyDesdeBD();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(canal);
    };
  }, [supabase, cargarComandasHoyDesdeBD]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-white/10 bg-stone-900/90 p-5">
        <div className="flex items-center gap-3.5">
          <span className="h-3.5 w-3.5 rounded-full bg-emerald-400" />
          <div>
            <h1 className="text-lg font-black text-white">
              Estación de impresión en tiempo real
            </h1>
            <p className="text-xs text-stone-400">
<<<<<<< HEAD
              {activa
                ? "Activa en este equipo: imprime automáticamente al llegar comandas, reservas, recibos normales o anulaciones de hoy."
                : "Apagada: muestra todas las comandas, reservas y recibos de hoy en tiempo real y puedes imprimir cualquiera con su botón."}
=======
              Recepción en vivo en caja: todas las comandas, anulaciones y
              recibos de hoy aparecen aquí ordenados para imprimir manualmente
              desde cada tarjeta.
>>>>>>> 7efc8b8981866ec6a473c21a77ce757b8ae1f1a5
            </p>
          </div>
        </div>

        <span className="rounded-2xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-2 text-xs font-black text-emerald-300">
          🖨️ Impresión manual por ticket
        </span>
      </div>

      <div className="rounded-3xl border border-white/10 bg-stone-900/70 p-5">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-sm font-black uppercase tracking-wider text-amber-300">
            Comandas y recibos de hoy ({obtenerClaveDiaBolivia()})
          </h2>
          <span className="rounded-full bg-white/5 px-3 py-1 text-xs font-bold tabular-nums text-stone-300">
            {comandasDia.length}{" "}
            {comandasDia.length === 1 ? "registro" : "registros"}
          </span>
        </div>

        {cargando && comandasDia.length === 0 ? (
          <div className="py-10 text-center text-xs text-stone-400">
            Cargando comandas y recibos del día…
          </div>
        ) : comandasDia.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 py-12 text-center">
            <p className="text-sm font-bold text-stone-300">
              Aún no hay comandas ni recibos registrados hoy
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Cuando los meseros o caja manden comandas, reservas, cobren o
              anulen algo, aparecerá aquí en orden.
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {comandasDia.map((cmd) => {
              const esCambio = cmd.tipo === "CAMBIO_COMANDA";
              const esRecibo = cmd.tipo === "RECIBO_COBRO";
              const estaImprimiendo = imprimiendoId === cmd.id;

              return (
                <li
                  key={cmd.id}
                  className={`rounded-2xl border p-4 ${
                    esCambio
                      ? "border-rose-400/30 bg-rose-950/20"
                      : esRecibo
                        ? "border-emerald-400/35 bg-emerald-950/15"
                        : cmd.esReserva
                          ? "border-sky-400/35 bg-sky-950/20"
                          : cmd.esLlevar
                            ? "border-amber-400/35 bg-amber-950/15"
                            : "border-white/10 bg-stone-950/80"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-black ${
                          esCambio
                            ? "bg-rose-500/20 text-rose-200"
                            : esRecibo
                              ? "bg-sky-400/20 text-sky-200"
                              : cmd.esReserva
                                ? "bg-sky-400/20 text-sky-200"
                                : "bg-emerald-400/15 text-emerald-300"
                        }`}
                      >
                        {esCambio
                          ? "ANULACIÓN / CAMBIO"
                          : esRecibo
                            ? `RECIBO (${cmd.recibo?.metodo?.toUpperCase() || "PAGO"})`
                            : cmd.esReserva
                              ? "📅 RESERVA"
                              : "COMANDA"}
                      </span>

                      <span className="rounded-xl border border-amber-300/50 bg-amber-400/20 px-3 py-1 text-sm font-black uppercase tracking-wide text-amber-200">
                        {esRecibo
                          ? `💵 COBRO: ${cmd.cobradoPor || cmd.mesero}`
                          : `👤 ${cmd.mesero}`}
                      </span>

                      {cmd.esLlevar && !cmd.esReserva && (
                        <span className="rounded-lg border border-amber-400/40 bg-amber-400/20 px-2 py-0.5 text-[11px] font-black text-amber-200">
                          🛍️ PARA LLEVAR
                        </span>
                      )}

                      <span className="text-sm font-extrabold text-white">
                        {cmd.destino}
                      </span>
                      <span className="text-xs font-bold tabular-nums text-stone-400">
                        · {cmd.horaEnvio}
                        {esRecibo ? ` · Atendió: ${cmd.mesero}` : ""}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={estaImprimiendo}
                      onClick={() => void ejecutarImpresionComanda(cmd)}
                      className="rounded-xl border border-amber-400/40 bg-amber-400/15 px-3.5 py-1.5 text-xs font-black text-amber-200 transition hover:bg-amber-400 hover:text-stone-950 active:scale-95 disabled:opacity-50"
                    >
                      {estaImprimiendo
                        ? "Imprimiendo…"
                        : esRecibo
                          ? "🧾 Reimprimir recibo"
                          : "🖨️ Imprimir comanda"}
                    </button>
                  </div>

                  {esCambio && cmd.itemQuitado ? (
                    <div className="mt-2.5 space-y-1 text-xs">
                      <p className="font-bold text-rose-200">
                        ANULAR: {cmd.itemQuitado.cantidad}x{" "}
                        {cmd.itemQuitado.nombre}
                      </p>
                      {cmd.itemNuevo && (
                        <p className="font-bold text-emerald-300">
                          REEMPLAZO: {cmd.itemNuevo.cantidad}x{" "}
                          {cmd.itemNuevo.nombre}
                        </p>
                      )}
                    </div>
                  ) : esRecibo && cmd.recibo ? (
                    <div className="mt-2.5 space-y-1.5 text-xs text-stone-200">
                      <p className="font-extrabold text-emerald-300">
                        Total cobrado: Bs {cmd.recibo.total.toFixed(2)} (
                        {cmd.recibo.metodo.toUpperCase()})
                        {cmd.recibo.propina > 0
                          ? ` · Propina: Bs ${cmd.recibo.propina.toFixed(2)}`
                          : ""}
                      </p>
                      {cmd.recibo.items.length > 0 && (
                        <ul className="space-y-0.5 text-[11px] text-stone-300">
                          {cmd.recibo.items.map((it, idx) => (
                            <li key={`${it.nombre}-${idx}`}>
                              {it.cantidad}× {it.nombre} — Bs{" "}
                              {Number(it.subtotal || 0).toFixed(2)}
                            </li>
                          ))}
                        </ul>
                      )}
                      {cmd.recibo.nota && (
                        <p className="text-[11px] text-stone-400">
                          {cmd.recibo.nota}
                        </p>
                      )}
                    </div>
                  ) : (
                    <ul className="mt-2.5 space-y-1 text-xs text-stone-200">
                      {cmd.items.map((it, idx) => (
                        <li
                          key={`${it.id}-${idx}`}
                          className="flex items-center justify-between gap-2"
                        >
                          <span>
                            <strong className="text-amber-300">
                              {it.cantidad}x
                            </strong>{" "}
                            {it.nombre}
                            {it.notas ? (
                              <span className="ml-1.5 text-[11px] text-stone-400">
                                ({it.notas})
                              </span>
                            ) : null}
                          </span>
                          <span className="tabular-nums text-[11px] text-stone-400">
                            {it.horaPedido}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}