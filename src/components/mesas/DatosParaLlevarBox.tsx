"use client";

export function DatosParaLlevarBox({
  esLlevar,
  codigoLlevar,
  clienteNombre,
  onChangeCliente,
  mesaVinculadaId,
  mesasDisponiblesParaVincular = [],
  onChangeMesaVinculada,
}: {
  esLlevar: boolean;
  codigoLlevar: string;
  clienteNombre: string;
  onChangeCliente: (val: string) => void;
  mesaVinculadaId: string;
  mesasDisponiblesParaVincular?: { id: string; label: string }[];
  onChangeMesaVinculada: (mesaId: string) => void;
}) {
  return (
    <div className="mb-2.5 space-y-2 rounded-2xl border border-amber-400/25 bg-stone-950/90 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-black uppercase tracking-wider text-amber-300">
          {esLlevar ? "🛍️ Pedido para llevar" : "🛍️ Extra para llevar en mesa"}
        </span>
        <span className="rounded-lg bg-amber-400/15 px-2 py-0.5 text-xs font-black tabular-nums text-amber-200">
          {codigoLlevar}
        </span>
      </div>

      <div>
        <label className="mb-1 block text-[11px] font-semibold text-stone-300">
          ¿Para quién es / quién lo recibe?
        </label>
        <input
          value={clienteNombre}
          onChange={(e) => onChangeCliente(e.target.value)}
          placeholder="Ej. Sra. Martha / Don Luis"
          className="w-full rounded-xl border border-white/10 bg-stone-900 px-3 py-2 text-sm text-white placeholder:text-stone-500 focus:border-amber-400/60 focus:outline-none"
        />
      </div>

      {!esLlevar && mesasDisponiblesParaVincular.length > 0 && (
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-stone-300">
            Entregar y cobrar en esta mesa (opcional)
          </label>
          <select
            value={mesaVinculadaId}
            onChange={(e) => onChangeMesaVinculada(e.target.value)}
            className="w-full rounded-xl border border-white/10 bg-stone-900 px-2.5 py-2 text-xs text-white focus:border-amber-400/60 focus:outline-none"
          >
            <option value="">Solo para llevar (independiente)</option>
            {mesasDisponiblesParaVincular.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
