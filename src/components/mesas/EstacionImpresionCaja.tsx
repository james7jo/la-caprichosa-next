"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  enviarCambioOAnulacionCocina,
  enviarComandaCocina,
  type ItemParaCocina,
} from "@/lib/print/comanda-cocina";

export type EventoImpresionCocina =
  | {
      tipo: "NUEVA_COMANDA";
      pedidoId: string | null;
      mesaId: string | null;
      mesero: string;
      destino: string;
      horaEnvio: string;
      items: ItemParaCocina[];
    }
  | {
      tipo: "CAMBIO_COMANDA";
      pedidoId: string | null;
      mesaId: string | null;
      mesero: string;
      destino: string;
      tipoCambio: "ANULACION" | "REEMPLAZO";
      itemQuitado: { nombre: string; cantidad: number; notas?: string | null };
      itemNuevo?: {
        nombre: string;
        cantidad: number;
        notas?: string | null;
      } | null;
    };

const CLAVE_ESTACION_ACTIVA = "estacion-impresion-activa";

export function EstacionImpresionCaja() {
  const [activa, setActiva] = useState(false);
  const [ultimoTicket, setUltimoTicket] = useState<string | null>(null);
  const procesadosRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      const guardado = localStorage.getItem(CLAVE_ESTACION_ACTIVA);
      if (guardado === "1") setActiva(true);
    } catch {
      /* sin almacenamiento */
    }
  }, []);

  function alternarEstacion() {
    setActiva((prev) => {
      const sig = !prev;
      try {
        localStorage.setItem(CLAVE_ESTACION_ACTIVA, sig ? "1" : "0");
      } catch {
        /* sin almacenamiento */
      }
      return sig;
    });
  }

  useEffect(() => {
    if (!activa) return;

    const supabase = createClient();
    const canal = supabase.channel("impresion-cocina-caja", {
      config: { broadcast: { self: false } },
    });

    canal.on("broadcast", { event: "ticket_cocina" }, async ({ payload }) => {
      const evento = payload as EventoImpresionCocina | undefined;
      if (!evento) return;

      const huella =
        evento.tipo === "NUEVA_COMANDA"
          ? `N:${evento.pedidoId ?? ""}:${evento.horaEnvio}:${evento.items.map((i) => `${i.nombre}-${i.cantidad}`).join(",")}`
          : `C:${evento.pedidoId ?? ""}:${evento.tipoCambio}:${evento.itemQuitado.nombre}:${evento.itemQuitado.cantidad}`;

      if (procesadosRef.current.has(huella)) return;
      procesadosRef.current.add(huella);
      setTimeout(() => procesadosRef.current.delete(huella), 4000);

      if (evento.tipo === "NUEVA_COMANDA") {
        await enviarComandaCocina({
          pedidoId: evento.pedidoId,
          mesaId: evento.mesaId,
          mesero: evento.mesero,
          destino: evento.destino,
          horaEnvio: evento.horaEnvio,
          items: evento.items,
        });
        setUltimoTicket(`Comanda · ${evento.destino} (${evento.horaEnvio})`);
      } else {
        await enviarCambioOAnulacionCocina({
          pedidoId: evento.pedidoId,
          mesaId: evento.mesaId,
          mesero: evento.mesero,
          destino: evento.destino,
          tipoCambio: evento.tipoCambio,
          itemQuitado: evento.itemQuitado,
          itemNuevo: evento.itemNuevo,
        });
        setUltimoTicket(`Anulación · ${evento.destino}`);
      }
    });

    canal.subscribe();

    return () => {
      supabase.removeChannel(canal);
    };
  }, [activa]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-stone-900/90 px-3.5 py-2.5 text-xs">
      <div className="flex items-center gap-2.5">
        <span
          className={`h-2.5 w-2.5 rounded-full ${
            activa ? "bg-emerald-400" : "bg-stone-500"
          }`}
        />
        <div>
          <p className="font-extrabold text-white">
            Estación de impresión (Dascom 80mm USB)
          </p>
          <p className="text-[11px] text-stone-400">
            {activa
              ? ultimoTicket
                ? `Escuchando · Último: ${ultimoTicket}`
                : "Escuchando comandas de los celulares en tiempo real…"
              : "Apagada en este equipo"}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={alternarEstacion}
        className={`rounded-xl px-3.5 py-2 font-black transition active:scale-95 ${
          activa
            ? "bg-emerald-400 text-stone-950"
            : "border border-white/15 bg-stone-950 text-stone-200"
        }`}
      >
        {activa ? "🖨️ Activa aquí" : "Activar aquí"}
      </button>
    </div>
  );
}
