"use client";

import { useMemo } from "react";

export type PersonalAperturaItem = {
  id: string;
  nombre: string;
  rol: string;
};

export interface ModalAperturaCajaPersonaProps {
  abierto: boolean;
  personal: PersonalAperturaItem[];
  montosPorPersona: Record<string, string>;
  onChangeMonto: (personaId: string, valor: string) => void;
  procesando: boolean;
  onCancelar: () => void;
  onConfirmar: () => void;
}

export function ModalAperturaCajaPersona({
  abierto,
  personal,
  montosPorPersona,
  onChangeMonto,
  procesando,
  onCancelar,
  onConfirmar,
}: ModalAperturaCajaPersonaProps) {
  const todosMontosInicialesValidos = useMemo(() => {
    if (personal.length === 0) return false;
    return personal.every((p) => {
      const val = (montosPorPersona[p.id] ?? "").trim();
      if (val === "") return false;
      const num = Number(val);
      return !Number.isNaN(num) && num >= 0;
    });
  }, [personal, montosPorPersona]);

  if (!abierto) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg space-y-4 rounded-3xl border border-white/10 bg-stone-900 p-6 shadow-2xl">
        <div>
          <h3 className="text-lg font-black text-white">
            Abrir caja por persona
          </h3>
          <p className="mt-0.5 text-xs text-stone-400">
            Asigna el monto inicial de cada mesero/cajero (puede ser 0, 2 o
            más). Se guardará en su cierre individual.
          </p>
        </div>

        <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
          {personal.map((persona) => (
            <div
              key={persona.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-stone-950 p-3"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-white">
                  {persona.nombre}
                </p>
                <p className="text-[11px] uppercase text-stone-400">
                  {persona.rol}
                </p>
              </div>
              <label className="flex items-center gap-1.5 text-xs text-stone-300">
                <span>Bs</span>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={montosPorPersona[persona.id] ?? ""}
                  onChange={(e) => onChangeMonto(persona.id, e.target.value)}
                  placeholder="Ej. 0 o 2"
                  className="w-24 rounded-xl border border-white/15 bg-stone-900 px-2.5 py-1.5 text-right text-sm font-bold text-white placeholder:font-normal placeholder:text-stone-500"
                />
              </label>
            </div>
          ))}
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancelar}
            className="flex-1 rounded-xl border border-white/15 bg-stone-950 py-2.5 text-xs font-bold text-stone-300"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={procesando || !todosMontosInicialesValidos}
            onClick={onConfirmar}
            className="flex-1 rounded-xl bg-emerald-400 py-2.5 text-xs font-black text-stone-950 hover:bg-emerald-300 disabled:opacity-45"
          >
            {procesando ? "Abriendo..." : "Confirmar apertura"}
          </button>
        </div>
      </div>
    </div>
  );
}
