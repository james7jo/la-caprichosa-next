"use client";

import { DatosParaLlevarBox } from "./DatosParaLlevarBox";
import type {
  ItemPedidoComanda,
  MesaComandaActiva,
  ProductoComanda,
} from "./ModalMenuComanda";

export type PedidoComandaTicket = {
  id: string;
  origen: string;
  estado: string;
  mesa_id?: string | null;
  mesero_id?: string | null;
  cliente_nombre?: string | null;
  notas?: string | null;
  total: number;
  created_at?: string;
  items: ItemPedidoComanda[];
};

export type LineaTicketComanda = {
  key: string;
  nombre: string;
  cantidad: number;
  subtotal: number;
  nota?: string | null;
  item?: ItemPedidoComanda;
  prodId?: string;
  nuevo?: boolean;
  comandaEnviada?: boolean;
  bloqueadoEnCocina?: boolean;
  horaItem?: string;
  msRestantesEdicion?: number;
  puedeEditar?: boolean;
};

const fmtBs = (n: number) => `Bs ${Number(n || 0).toFixed(2)}`;

function formatCuentaRegresiva(msRestantes: number) {
  const totalSeg = Math.max(0, Math.ceil(msRestantes / 1000));
  const min = Math.floor(totalSeg / 60);
  const seg = totalSeg % 60;
  return `${String(min).padStart(2, "0")}:${String(seg).padStart(2, "0")}`;
}

export function TicketComandaPanel({
  esLlevar,
  mostrarBloqueLlevar,
  codigoLlevar,
  clienteLlevar,
  onChangeClienteLlevar,
  mesaVinculadaId,
  mesasDisponiblesParaVincular,
  onChangeMesaVinculada,
  mesasDisponiblesParaCambiar = [],
  nuevaMesaDestinoId = "",
  onChangeNuevaMesaDestino,
  motivoCambioMesa = "",
  onChangeMotivoCambioMesa,
  onConfirmarCambioMesa,
  cambiandoMesa = false,
  pedidoActual,
  nombreMeseroOriginal,
  ultimoEnvioHora,
  totalProductos,
  lineas,
  porId,
  emojiCategoria,
  urlMini,
  procesandoIds,
  onVolverMenu,
  onSumar,
  onRestar,
  onQuitarGuardado,
  totalAcumulado,
  botonMandarTexto,
  mandarDeshabilitado,
  onMandar,
}: {
  esLlevar: boolean;
  mostrarBloqueLlevar: boolean;
  codigoLlevar: string;
  clienteLlevar: string;
  onChangeClienteLlevar: (val: string) => void;
  mesaVinculadaId: string;
  mesasDisponiblesParaVincular: { id: string; label: string }[];
  onChangeMesaVinculada: (mesaId: string) => void;
  mesasDisponiblesParaCambiar?: MesaComandaActiva[];
  nuevaMesaDestinoId?: string;
  onChangeNuevaMesaDestino?: (mesaId: string) => void;
  motivoCambioMesa?: string;
  onChangeMotivoCambioMesa?: (motivo: string) => void;
  onConfirmarCambioMesa?: () => void;
  cambiandoMesa?: boolean;
  pedidoActual: PedidoComandaTicket | null;
  nombreMeseroOriginal: string;
  ultimoEnvioHora: string | null;
  totalProductos: number;
  lineas: LineaTicketComanda[];
  porId: Map<string, ProductoComanda>;
  emojiCategoria: Map<string, string>;
  urlMini: (url: string, ancho: number) => string;
  procesandoIds: string[];
  onVolverMenu: () => void;
  onSumar: (id: string) => void;
  onRestar: (id: string) => void;
  onQuitarGuardado: (it: ItemPedidoComanda) => void;
  totalAcumulado: number;
  botonMandarTexto: string;
  mandarDeshabilitado: boolean;
  onMandar: () => void;
}) {
  const puedeCambiarMesa =
    !esLlevar && Boolean(pedidoActual) && Boolean(onConfirmarCambioMesa);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-white/[0.07] px-3 py-2">
        <button
          type="button"
          onClick={onVolverMenu}
          className="flex h-9 items-center gap-1 rounded-xl bg-white/10 px-2.5 text-xs font-extrabold text-white active:scale-95 lg:hidden"
        >
          ← Menú
        </button>
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-extrabold text-white">Pedido</h4>
          <p className="truncate text-[11px] text-stone-400">
            Atendió:{" "}
            <span className="font-bold text-stone-200">
              {nombreMeseroOriginal}
            </span>
            {String(pedidoActual?.notas ?? "").includes("[RELEVO")
              ? " · Con relevo"
              : ""}
            {ultimoEnvioHora ? ` · enviada ${ultimoEnvioHora}` : ""}
          </p>
        </div>
        <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-bold tabular-nums text-amber-300">
          {totalProductos} {totalProductos === 1 ? "prod." : "prods."}
        </span>
      </div>

      {puedeCambiarMesa && (
        <div className="border-b border-white/[0.07] px-3 py-1.5 text-xs">
          <details className="rounded-xl border border-amber-400/25 bg-stone-950/70 px-2.5 py-1.5">
            <summary className="cursor-pointer select-none font-bold text-amber-200">
              🔄 Cambiar de mesa
            </summary>
            <div className="mt-2 space-y-1.5 pb-1">
              {mesasDisponiblesParaCambiar.length === 0 ? (
                <p className="text-[11px] text-stone-400">
                  No hay otras mesas libres habilitadas ahora.
                </p>
              ) : (
                <>
                  <select
                    value={nuevaMesaDestinoId}
                    onChange={(e) => onChangeNuevaMesaDestino?.(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-stone-900 px-2 py-2 text-xs text-white"
                  >
                    <option value="">Elegir mesa libre destino…</option>
                    {mesasDisponiblesParaCambiar.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nombre || `Mesa ${m.numero}`} ({m.zona})
                      </option>
                    ))}
                  </select>
                  <input
                    value={motivoCambioMesa}
                    onChange={(e) => onChangeMotivoCambioMesa?.(e.target.value)}
                    placeholder="Motivo (opcional, ej. junto a ventana)"
                    className="w-full rounded-lg border border-white/10 bg-stone-900 px-2.5 py-1.5 text-xs text-white placeholder:text-stone-500"
                  />
                  <button
                    type="button"
                    disabled={cambiandoMesa || !nuevaMesaDestinoId}
                    onClick={onConfirmarCambioMesa}
                    className="w-full rounded-lg bg-amber-400 px-3 py-2 text-xs font-black text-stone-950 disabled:opacity-40"
                  >
                    {cambiandoMesa ? "Moviendo…" : "Confirmar cambio de mesa"}
                  </button>
                </>
              )}
            </div>
          </details>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-1.5">
        {mostrarBloqueLlevar && (
          <DatosParaLlevarBox
            esLlevar={esLlevar}
            codigoLlevar={codigoLlevar}
            clienteNombre={clienteLlevar}
            onChangeCliente={onChangeClienteLlevar}
            mesaVinculadaId={mesaVinculadaId}
            mesasDisponiblesParaVincular={mesasDisponiblesParaVincular}
            onChangeMesaVinculada={onChangeMesaVinculada}
          />
        )}

        {lineas.length === 0 ? (
          <div className="grid place-items-center rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center">
            <span className="text-2xl">👆</span>
            <p className="mt-1.5 text-xs font-bold text-stone-200">
              Toca un producto para añadirlo
            </p>
            <p className="mt-0.5 text-[11px] text-stone-500">
              Cada toque suma uno. Se guarda al mandar.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {lineas.map((l) => {
              const prod = l.prodId ? porId.get(l.prodId) : undefined;
              const ocupado = l.item
                ? procesandoIds.includes(l.item.id)
                : false;
              const msRest = l.msRestantesEdicion ?? 0;
              const editableActivo = Boolean(l.nuevo || l.puedeEditar);

              return (
                <li
                  key={l.key}
                  className={`flex items-center gap-2 py-1.5 ${
                    ocupado ? "opacity-50" : ""
                  }`}
                >
                  <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-stone-800 text-base">
                    {prod?.imagen_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={urlMini(prod.imagen_url, 120)}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      (prod && emojiCategoria.get(prod.categoria)) || "🍽️"
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-white">
                      {l.nombre}
                    </p>
                    <p className="flex flex-wrap items-center gap-1 text-[10px] tabular-nums text-stone-400">
                      {fmtBs(l.subtotal)}
                      {l.horaItem && <span>🕒 {l.horaItem}</span>}
                      {l.comandaEnviada && !l.bloqueadoEnCocina && (
                        <span className="font-bold text-emerald-300">
                          ✓ comandada
                        </span>
                      )}
                      {l.nuevo && (
                        <span className="rounded bg-amber-400/20 px-1 font-bold text-amber-300">
                          nuevo
                        </span>
                      )}
                      {!l.nuevo && msRest > 0 && (
                        <span className="rounded bg-sky-400/15 px-1 py-0.5 font-extrabold text-sky-300">
                          ⏱ {formatCuentaRegresiva(msRest)}
                        </span>
                      )}
                      {l.bloqueadoEnCocina && (
                        <span className="font-semibold text-stone-500">
                          · en cocina (bloqueado)
                        </span>
                      )}
                    </p>
                    {l.nota && (
                      <p className="truncate text-[10px] font-semibold text-amber-300">
                        {l.nota}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {l.nuevo ? (
                      <button
                        type="button"
                        aria-label="Menos"
                        onClick={() => l.prodId && onRestar(l.prodId)}
                        className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-base font-black text-white active:scale-90"
                      >
                        {l.cantidad <= 1 ? "🗑" : "−"}
                      </button>
                    ) : (
                      editableActivo && (
                        <button
                          type="button"
                          disabled={ocupado}
                          aria-label="Quitar del pedido"
                          onClick={() => l.item && onQuitarGuardado(l.item)}
                          className="grid h-8 w-8 place-items-center rounded-lg bg-rose-500/15 text-sm active:scale-90 disabled:opacity-40"
                        >
                          🗑
                        </button>
                      )
                    )}

                    <span className="w-5 text-center text-xs font-black tabular-nums text-white">
                      {l.cantidad}
                    </span>

                    {editableActivo && l.prodId && (
                      <button
                        type="button"
                        disabled={ocupado}
                        aria-label="Más"
                        onClick={() => l.prodId && onSumar(l.prodId)}
                        className="grid h-8 w-8 place-items-center rounded-lg bg-amber-400 text-base font-black text-stone-950 active:scale-90 disabled:opacity-30"
                      >
                        +
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div
        className="space-y-2 border-t border-white/[0.08] bg-stone-950/70 p-2.5"
        style={{ paddingBottom: "max(0.625rem, env(safe-area-inset-bottom))" }}
      >
        <div className="flex items-end justify-between">
          <span className="text-[11px] font-bold text-stone-300">
            Total · lo cobra caja
          </span>
          <span className="text-xl font-black tabular-nums text-emerald-300">
            {fmtBs(totalAcumulado)}
          </span>
        </div>
        <button
          type="button"
          disabled={mandarDeshabilitado}
          onClick={onMandar}
          className="w-full rounded-xl bg-emerald-400 py-3 text-xs font-black text-stone-950 shadow-lg shadow-emerald-500/20 transition active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-stone-700 disabled:text-stone-400 disabled:shadow-none"
        >
          {botonMandarTexto}
        </button>
      </div>
    </div>
  );
}