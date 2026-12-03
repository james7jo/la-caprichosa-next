"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { bs, formatHora } from "@/lib/reportes/utilidades";
import {
  calcularEsperadoPersona,
  cargarDatosCierrePorPersona,
  guardarEntregaIndividualEnBd,
  type CajaPersonaItem,
  type InfoPerfil,
  type MetricaPersona,
  type ResumenGeneralCierre,
} from "./cierreJornada.consultas";

export type { CajaPersonaItem, ResumenGeneralCierre };

interface Props {
  abierto: boolean;
  cajasTurno: CajaPersonaItem[];
  resumenGeneral: ResumenGeneralCierre | null;
  cargandoResumen: boolean;
  mesasPendientesCount: number;
  procesandoGeneral: boolean;
  onCerrarModal: () => void;
  onConfirmarCierreGeneral: (payload: {
    recibidoPorCajaId: Record<string, number>;
    obsPorCajaId: Record<string, string>;
    esperadoPorCajaId: Record<string, number>;
  }) => Promise<void>;
  onRefrescarTurno: () => Promise<void>;
}

const MOTIVO_FALTANTE_DEFECTO = "Motivo faltante para descuento fin de mes";

function observacionFinal(motivo: string, dif: number | null): string {
  const t = motivo.trim();
  if (t) return t;
  if (dif !== null && dif < -0.005) return MOTIVO_FALTANTE_DEFECTO;
  if (dif !== null && dif > 0.005) return `Excedente de ${bs(dif)}`;
  return "";
}

function agruparPorPedido(cobros: MetricaPersona["cobros"]) {
  const mapa = new Map<
    string,
    {
      id: string;
      etiqueta: string;
      hora: string;
      total: number;
      partes: { metodo: string; monto: number }[];
    }
  >();
  cobros.forEach((cb) => {
    const k = cb.pedidoId ? `p-${cb.pedidoId}` : `c-${cb.id}`;
    const actual = mapa.get(k) ?? {
      id: k,
      etiqueta: cb.etiqueta,
      hora: cb.hora,
      total: 0,
      partes: [],
    };
    actual.partes.push({ metodo: cb.metodo, monto: cb.monto });
    actual.total += cb.monto;
    if (cb.hora > actual.hora) actual.hora = cb.hora;
    mapa.set(k, actual);
  });
  return Array.from(mapa.values());
}

export function ModalCierreJornada({
  abierto,
  cajasTurno,
  resumenGeneral,
  cargandoResumen,
  mesasPendientesCount,
  procesandoGeneral,
  onCerrarModal,
  onConfirmarCierreGeneral,
  onRefrescarTurno,
}: Props) {
  const [listaAuditables, setListaAuditables] = useState<CajaPersonaItem[]>([]);
  const [metricasPorUsuario, setMetricasPorUsuario] = useState<
    Record<string, MetricaPersona>
  >({});
  const [perfilesInfo, setPerfilesInfo] = useState<Record<string, InfoPerfil>>(
    {},
  );
  const [cargandoPersonas, setCargandoPersonas] = useState(false);
  const [recibidoInput, setRecibidoInput] = useState<Record<string, string>>(
    {},
  );
  const [obsInput, setObsInput] = useState<Record<string, string>>({});
  const [entregadoIds, setEntregadoIds] = useState<Record<string, boolean>>({});
  const [guardandoCajaId, setGuardandoCajaId] = useState<string | null>(null);
  const [expandidoUsuarioId, setExpandidoUsuarioId] = useState<string | null>(
    null,
  );
  const [errorLocal, setErrorLocal] = useState<string | null>(null);
  const [avisoIndividual, setAvisoIndividual] = useState<string | null>(null);

  const sincronizadoRef = useRef(false);

  useEffect(() => {
    if (!abierto) {
      sincronizadoRef.current = false;
      setAvisoIndividual(null);
      setErrorLocal(null);
    }
  }, [abierto]);

  const refrescarDesglose = useCallback(async () => {
    if (!abierto) return;
    if (!sincronizadoRef.current) setCargandoPersonas(true);
    setErrorLocal(null);

    try {
      const data = await cargarDatosCierrePorPersona(cajasTurno);
      setListaAuditables(data.listaAuditables);
      setMetricasPorUsuario(data.metricasPorUsuario);
      setPerfilesInfo(data.perfilesInfo);

      if (!sincronizadoRef.current) {
        const recInit: Record<string, string> = {};
        const obsInit: Record<string, string> = {};
        const entInit: Record<string, boolean> = {};

        data.listaAuditables.forEach((c) => {
          const tieneGuardado =
            c.efectivoContado !== null && c.efectivoContado !== undefined;
          recInit[c.id] = tieneGuardado ? String(c.efectivoContado) : "";
          obsInit[c.id] = c.observaciones ?? "";
          entInit[c.id] = Boolean(
            tieneGuardado || c.cerradoEn || c.estado === "cerrado",
          );
        });

        setRecibidoInput(recInit);
        setObsInput(obsInit);
        setEntregadoIds(entInit);
        sincronizadoRef.current = true;
      }
    } catch (e) {
      setErrorLocal(
        e instanceof Error
          ? e.message
          : "No se pudo cargar el cierre por persona.",
      );
    } finally {
      setCargandoPersonas(false);
    }
  }, [abierto, cajasTurno]);

  useEffect(() => {
    void refrescarDesglose();
  }, [refrescarDesglose]);

  if (!abierto) return null;

  async function handleMarcarEntregado(cajaP: CajaPersonaItem) {
    const raw = (recibidoInput[cajaP.id] ?? "").trim();
    if (raw === "") {
      setErrorLocal(`Escribe cuánto entregó ${cajaP.nombre}.`);
      return;
    }
    const contadoNum = Number(raw);
    if (Number.isNaN(contadoNum) || contadoNum < 0) {
      setErrorLocal(`Monto inválido para ${cajaP.nombre}.`);
      return;
    }

    setGuardandoCajaId(cajaP.id);
    setErrorLocal(null);
    setAvisoIndividual(null);

    const esperadoPersona = calcularEsperadoPersona(
      cajaP.montoInicial,
      metricasPorUsuario[cajaP.usuarioId],
    );
    const difPersona = Number((contadoNum - esperadoPersona).toFixed(2));
    const obsTexto = observacionFinal(obsInput[cajaP.id] ?? "", difPersona);

    try {
      const idReal = await guardarEntregaIndividualEnBd({
        caja: cajaP,
        contadoNum,
        esperadoPersona,
        obsTexto,
      });

      setListaAuditables((prev) =>
        prev.map((item) =>
          item.id === cajaP.id
            ? {
                ...item,
                id: idReal,
                efectivoContado: contadoNum,
                diferencia: difPersona,
                observaciones: obsTexto || null,
              }
            : item,
        ),
      );

      if (idReal !== cajaP.id) {
        setRecibidoInput((prev) => {
          const next = { ...prev, [idReal]: String(contadoNum) };
          delete next[cajaP.id];
          return next;
        });
        setObsInput((prev) => {
          const next = { ...prev, [idReal]: obsInput[cajaP.id] ?? "" };
          delete next[cajaP.id];
          return next;
        });
      }

      setEntregadoIds((prev) => ({ ...prev, [idReal]: true }));
      setAvisoIndividual(
        `${cajaP.nombre}: recibido ${bs(contadoNum)} · diferencia ${difPersona >= 0 ? "+" : ""}${bs(difPersona)}.`,
      );
      await onRefrescarTurno();
    } catch (e) {
      setErrorLocal(
        e instanceof Error ? e.message : "No se pudo guardar la entrega.",
      );
    } finally {
      setGuardandoCajaId(null);
    }
  }

  const personasSinMonto = listaAuditables.filter((c) => {
    const raw = (recibidoInput[c.id] ?? "").trim();
    if (raw === "") return true;
    const num = Number(raw);
    return Number.isNaN(num) || num < 0;
  }).length;

  const cierreBloqueado =
    mesasPendientesCount > 0 || personasSinMonto > 0 || procesandoGeneral;

  async function handleConfirmarGeneral() {
    setErrorLocal(null);
    const recibidoPorCajaId: Record<string, number> = {};
    const obsPorCajaId: Record<string, string> = {};
    const esperadoPorCajaId: Record<string, number> = {};

    for (const c of listaAuditables) {
      const raw = (recibidoInput[c.id] ?? "").trim();
      const num = Number(raw);
      if (raw === "" || Number.isNaN(num) || num < 0) {
        setErrorLocal(`Revisa el monto de ${c.nombre}.`);
        return;
      }
      const esperado = calcularEsperadoPersona(
        c.montoInicial,
        metricasPorUsuario[c.usuarioId],
      );
      recibidoPorCajaId[c.id] = num;
      esperadoPorCajaId[c.id] = esperado;
      obsPorCajaId[c.id] = observacionFinal(
        obsInput[c.id] ?? "",
        Number((num - esperado).toFixed(2)),
      );
    }

    await onConfirmarCierreGeneral({
      recibidoPorCajaId,
      obsPorCajaId,
      esperadoPorCajaId,
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-5"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[92vh] w-full max-w-7xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-stone-900 shadow-2xl">
        <header className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-6 py-4">
          <div>
            <h2 className="text-xl font-black text-white">Cierre de caja</h2>
            <p className="text-xs text-stone-400">
              Cuadrícula de entrega por persona, cierre de mesas y resumen del
              turno.
            </p>
          </div>
          <button
            type="button"
            onClick={onCerrarModal}
            disabled={procesandoGeneral}
            className="rounded-xl border border-white/15 px-4 py-2 text-xs font-bold text-stone-200 hover:bg-white/5 disabled:opacity-50"
          >
            Cerrar
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {avisoIndividual && (
            <div className="rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-2.5 text-xs font-bold text-emerald-200">
              {avisoIndividual}
            </div>
          )}
          {errorLocal && (
            <div className="rounded-2xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs font-bold text-rose-200">
              {errorLocal}
            </div>
          )}
          {mesasPendientesCount > 0 && (
            <div className="rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-2.5 text-xs font-bold text-amber-200">
              Hay {mesasPendientesCount} mesa(s) ocupada(s) o sucia(s).
            </div>
          )}

          {cargandoPersonas ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {[0, 1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-64 animate-pulse rounded-2xl bg-stone-950"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {listaAuditables.map((cajaP) => {
                const metrica = metricasPorUsuario[cajaP.usuarioId];
                const esperado = calcularEsperadoPersona(
                  cajaP.montoInicial,
                  metrica,
                );
                const rawRec = (recibidoInput[cajaP.id] ?? "").trim();
                const numRec = rawRec === "" ? null : Number(rawRec);
                const dif =
                  numRec !== null && !Number.isNaN(numRec)
                    ? Number((numRec - esperado).toFixed(2))
                    : null;
                const entregado = Boolean(entregadoIds[cajaP.id]);
                const expandido = expandidoUsuarioId === cajaP.usuarioId;
                const perfil = perfilesInfo[cajaP.usuarioId];
                const ventas = agruparPorPedido(metrica?.cobros ?? []);
                const totalMesasBs = ventas.reduce((s, v) => s + v.total, 0);

                return (
                  <article
                    key={cajaP.id}
                    className={`flex flex-col justify-between rounded-2xl border p-4 ${
                      entregado
                        ? "border-emerald-400/60 bg-emerald-950/25"
                        : "border-white/10 bg-stone-950"
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandidoUsuarioId(
                              expandido ? null : cajaP.usuarioId,
                            )
                          }
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-sm font-black text-white">
                            {cajaP.nombre}
                          </p>
                          <p className="truncate text-[11px] text-stone-400">
                            {perfil?.username
                              ? `@${perfil.username}`
                              : cajaP.rol}
                          </p>
                          <span className="mt-1 inline-block text-[11px] font-bold text-amber-300">
                            {expandido
                              ? "Ocultar ventas ▲"
                              : `Ver ventas (${ventas.length}) ▼`}
                          </span>
                        </button>
                        <span
                          className={`rounded-lg px-2 py-1 text-[10px] font-black uppercase ${
                            entregado
                              ? "bg-emerald-400 text-stone-950"
                              : "bg-amber-400/15 text-amber-300"
                          }`}
                        >
                          {entregado ? "Entregado" : "Pendiente"}
                        </span>
                      </div>

                      <div className="rounded-xl bg-stone-900 px-3 py-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-stone-400">
                            Mesas/cuentas ({ventas.length})
                          </span>
                          <span className="font-bold tabular-nums text-emerald-300">
                            {bs(totalMesasBs)}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[11px] text-stone-400">
                          {ventas.length > 0
                            ? ventas.map((v) => v.etiqueta).join(" · ")
                            : "Sin cobros registrados"}
                        </p>
                      </div>

                      {expandido && (
                        <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-white/10 bg-stone-900 p-2.5 text-[11px]">
                          {ventas.map((v) => (
                            <div
                              key={v.id}
                              className="flex items-center justify-between gap-2 border-b border-white/[0.06] pb-1 last:border-0"
                            >
                              <span className="truncate text-stone-200">
                                {v.etiqueta} ({formatHora(v.hora)}) ·{" "}
                                {v.partes
                                  .map((p) => `${p.metodo} ${bs(p.monto)}`)
                                  .join(" + ")}
                              </span>
                              <span className="font-bold tabular-nums text-emerald-300">
                                {bs(v.total)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="rounded-xl bg-stone-900 px-3 py-2.5">
                        <div className="flex items-baseline justify-between">
                          <span className="text-xs text-stone-400">
                            A rendir
                          </span>
                          <span className="text-xl font-black tabular-nums text-amber-300">
                            {bs(esperado)}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-stone-400">
                          Ini: {bs(cajaP.montoInicial)} · Ef:{" "}
                          {bs(metrica?.efectivoCobrado ?? 0)} · Egr: −
                          {bs(metrica?.egresosPersona ?? 0)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <label
                          htmlFor={`rec-${cajaP.id}`}
                          className="font-bold text-stone-300"
                        >
                          Recibido (Bs)
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setRecibidoInput((prev) => ({
                              ...prev,
                              [cajaP.id]: String(esperado),
                            }));
                            setEntregadoIds((prev) => ({
                              ...prev,
                              [cajaP.id]: false,
                            }));
                          }}
                          className="text-[11px] font-bold text-amber-300 hover:underline"
                        >
                          Exacto ({bs(esperado)})
                        </button>
                      </div>
                      <input
                        id={`rec-${cajaP.id}`}
                        type="number"
                        step="0.01"
                        min="0"
                        value={recibidoInput[cajaP.id] ?? ""}
                        onChange={(e) => {
                          const val = e.target.value;
                          setRecibidoInput((prev) => ({
                            ...prev,
                            [cajaP.id]: val,
                          }));
                          setEntregadoIds((prev) => ({
                            ...prev,
                            [cajaP.id]: false,
                          }));
                        }}
                        placeholder="0.00"
                        className="h-10 w-full rounded-xl border border-white/15 bg-stone-900 px-3 text-right text-sm font-black tabular-nums text-white"
                      />

                      {dif !== null && Math.abs(dif) >= 0.005 && (
                        <div className="space-y-1.5 rounded-xl border border-rose-400/35 bg-rose-500/10 p-2 text-[11px]">
                          <p className="font-bold text-rose-200">
                            Diferencia: {dif >= 0 ? "+" : ""}
                            {bs(dif)}
                          </p>
                          {dif < 0 && (
                            <input
                              type="text"
                              value={obsInput[cajaP.id] ?? ""}
                              onChange={(e) => {
                                const val = e.target.value;
                                setObsInput((prev) => ({
                                  ...prev,
                                  [cajaP.id]: val,
                                }));
                                setEntregadoIds((prev) => ({
                                  ...prev,
                                  [cajaP.id]: false,
                                }));
                              }}
                              placeholder={MOTIVO_FALTANTE_DEFECTO}
                              className="h-8 w-full rounded-lg border border-white/15 bg-stone-900 px-2 text-xs text-white"
                            />
                          )}
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={guardandoCajaId === cajaP.id}
                        onClick={() => void handleMarcarEntregado(cajaP)}
                        className={`h-10 w-full rounded-xl text-xs font-black transition disabled:opacity-50 ${
                          entregado
                            ? "border border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                            : "bg-emerald-400 text-stone-950 hover:bg-emerald-300"
                        }`}
                      >
                        {guardandoCajaId === cajaP.id
                          ? "Guardando..."
                          : entregado
                            ? "Entregado ✓"
                            : "Entregado"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {!cargandoResumen && resumenGeneral && (
            <section className="grid grid-cols-1 gap-3 rounded-2xl border border-white/10 bg-stone-950 p-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl bg-stone-900 p-3">
                <p className="text-stone-400">Efectivo esperado</p>
                <p className="mt-1 text-lg font-black tabular-nums text-emerald-300">
                  {bs(resumenGeneral.efectivoEnCaja)}
                </p>
              </div>
              <div className="rounded-xl bg-stone-900 p-3">
                <p className="text-stone-400">Total QR</p>
                <p className="mt-1 text-lg font-black tabular-nums text-sky-300">
                  {bs(resumenGeneral.totalQr)}
                </p>
              </div>
              <div className="rounded-xl bg-stone-900 p-3">
                <p className="text-stone-400">Churrasquería</p>
                <p className="mt-1 text-lg font-black tabular-nums text-amber-300">
                  {bs(resumenGeneral.churrasqueriaBs)}
                </p>
              </div>
              <div className="rounded-xl bg-stone-900 p-3">
                <p className="text-stone-400">Hamburguesería</p>
                <p className="mt-1 text-lg font-black tabular-nums text-orange-300">
                  {bs(resumenGeneral.hamburgueseriaBs)}
                </p>
              </div>
            </section>
          )}
        </div>

        <footer className="flex items-center justify-end gap-3 border-t border-white/[0.08] px-6 py-4">
          <button
            type="button"
            onClick={onCerrarModal}
            disabled={procesandoGeneral}
            className="rounded-xl border border-white/15 px-5 py-2.5 text-xs font-bold text-stone-200 hover:bg-white/5 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={cierreBloqueado}
            onClick={() => void handleConfirmarGeneral()}
            className="rounded-xl bg-rose-500 px-6 py-2.5 text-xs font-black text-white hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {procesandoGeneral ? "Cerrando..." : "Confirmar cierre general"}
          </button>
        </footer>
      </div>
    </div>
  );
}
