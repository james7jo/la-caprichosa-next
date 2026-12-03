"use client";

import {
  sumarMinutosAHoraInput,
  type OpcionLlegadaRapida,
} from "@/lib/reservas-pos";

const OPCIONES_LLEGADA: {
  id: OpcionLlegadaRapida;
  label: string;
  mins: number;
}[] = [
  { id: "15m", label: "15 min", mins: 15 },
  { id: "30m", label: "30 min", mins: 30 },
  { id: "1h", label: "1 hora", mins: 60 },
  { id: "2h", label: "2 horas", mins: 120 },
];

export function PasoDatosReserva({
  clienteNombre,
  onChangeClienteNombre,
  notaReserva,
  onChangeNotaReserva,
  atajoActivo,
  onChangeAtajoActivo,
  horaLlegadaInput,
  onChangeHoraLlegadaInput,
  horaLlegadaBo,
  onSiguiente,
}: {
  clienteNombre: string;
  onChangeClienteNombre: (v: string) => void;
  notaReserva: string;
  onChangeNotaReserva: (v: string) => void;
  atajoActivo: OpcionLlegadaRapida | null;
  onChangeAtajoActivo: (v: OpcionLlegadaRapida | null) => void;
  horaLlegadaInput: string;
  onChangeHoraLlegadaInput: (v: string) => void;
  horaLlegadaBo: string;
  onSiguiente: () => void;
}) {
  function aplicarAtajo(op: { id: OpcionLlegadaRapida; mins: number }) {
    const calc = sumarMinutosAHoraInput(op.mins);
    onChangeAtajoActivo(op.id);
    onChangeHoraLlegadaInput(calc.horaInput);
  }

  return (
    <div className="flex flex-1 flex-col justify-between gap-3 overflow-y-auto overscroll-contain p-3.5 sm:p-5">
      <div className="mx-auto w-full max-w-2xl space-y-3 rounded-2xl border border-sky-400/25 bg-stone-950 p-3.5 sm:p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-bold text-stone-300">
              Cliente / Quien llamó
            </label>
            <input
              type="text"
              value={clienteNombre}
              onChange={(e) => onChangeClienteNombre(e.target.value)}
              placeholder="Ej. Familia Quispe / Celular"
              className="h-10 w-full rounded-xl border border-white/10 bg-stone-900 px-3 text-xs text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold text-stone-300">
              Nota de reserva
            </label>
            <input
              type="text"
              value={notaReserva}
              onChange={(e) => onChangeNotaReserva(e.target.value)}
              placeholder="Ej. 6 personas / sin ají"
              className="h-10 w-full rounded-xl border border-white/10 bg-stone-900 px-3 text-xs text-white"
            />
          </div>
        </div>

        <div className="space-y-2 border-t border-white/[0.06] pt-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-sky-300">
              Llega en:
            </span>
            <span className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-black text-emerald-300">
              {horaLlegadaBo || "--:--"}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {OPCIONES_LLEGADA.map((op) => (
              <button
                key={op.id}
                type="button"
                onClick={() => aplicarAtajo(op)}
                className={`h-9 rounded-xl border text-xs font-black transition ${
                  atajoActivo === op.id
                    ? "border-sky-400 bg-sky-400 text-stone-950"
                    : "border-white/10 bg-stone-900 text-stone-200 hover:border-sky-400/40"
                }`}
              >
                {op.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-1.5 pt-0.5 sm:flex-row sm:items-center sm:justify-between">
            <label className="text-[11px] font-bold text-stone-400">
              Hora exacta de llegada
            </label>
            <input
              type="time"
              value={horaLlegadaInput}
              onChange={(e) => {
                onChangeAtajoActivo(null);
                onChangeHoraLlegadaInput(e.target.value);
              }}
              className="h-10 w-full rounded-xl border border-white/10 bg-stone-900 px-3 text-xs font-bold text-white sm:w-44"
            />
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-2xl">
        <button
          type="button"
          onClick={onSiguiente}
          className="h-11 w-full rounded-2xl bg-gradient-to-r from-sky-400 to-cyan-500 text-xs font-black uppercase tracking-wide text-stone-950 shadow-lg shadow-sky-500/20 transition hover:brightness-110"
        >
          Listo / Siguiente: Ver menú →
        </button>
      </div>
    </div>
  );
}
