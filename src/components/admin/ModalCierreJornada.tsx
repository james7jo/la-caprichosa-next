"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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

function nombreMetodo(metodo: string): string {
  const m = metodo.toLowerCase();
  if (m === "efectivo") return "Efectivo";
  if (m === "qr") return "QR";
  if (m === "mixto") return "Mixto";
  return metodo.toUpperCase();
}

function nombreRol(rol?: string | null): string {
  const r = String(rol || "").toLowerCase();
  if (r === "admin") return "Administrador";
  if (r === "cajero") return "Cajero";
  if (r === "mesero") return "Mesero";
  return rol || "Personal";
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

/* ------------------------------------------------------------------ */
/* Piezas visuales                                                     */
/* ------------------------------------------------------------------ */

const PALETAS = [
  "bg-amber-500/25 text-amber-200",
  "bg-sky-500/25 text-sky-200",
  "bg-emerald-500/25 text-emerald-200",
  "bg-rose-500/25 text-rose-200",
  "bg-violet-500/25 text-violet-200",
  "bg-orange-500/25 text-orange-200",
  "bg-teal-500/25 text-teal-200",
  "bg-fuchsia-500/25 text-fuchsia-200",
];

function hashTexto(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

function Avatar({
  nombre,
  semilla,
  url,
}: {
  nombre: string;
  semilla: string;
  url: string | null;
}) {
  const [fallo, setFallo] = useState(false);
  const iniciales =
    nombre
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join("") || "?";

  if (url && !fallo) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt={`Foto de ${nombre}`}
        onError={() => setFallo(true)}
        className="h-12 w-12 shrink-0 rounded-full border-2 border-white/15 object-cover sm:h-14 sm:w-14"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`grid h-12 w-12 shrink-0 place-items-center rounded-full border-2 border-white/10 text-base font-black sm:h-14 sm:w-14 sm:text-lg ${
        PALETAS[hashTexto(semilla) % PALETAS.length]
      }`}
    >
      {iniciales}
    </span>
  );
}

function Chevron({ abierto }: { abierto: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`h-4 w-4 transition-transform ${abierto ? "rotate-180" : ""}`}
    >
      <path d="m5 8 5 5 5-5" />
    </svg>
  );
}

function Check() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-5 w-5 shrink-0"
    >
      <path d="m4 10.5 4 4 8-9" />
    </svg>
  );
}

function Pieza({
  etiqueta,
  valor,
  tono = "text-white",
}: {
  etiqueta: string;
  valor: string;
  tono?: string;
}) {
  return (
    <span className="rounded-xl border border-white/10 bg-stone-950/90 px-2.5 py-1">
      <span className="block text-[11px] text-stone-400">{etiqueta}</span>
      <span className={`block text-sm font-bold tabular-nums ${tono}`}>
        {valor}
      </span>
    </span>
  );
}

function EtiquetaEstado({
  entregado,
  dif,
}: {
  entregado: boolean;
  dif: number | null;
}) {
  if (entregado) {
    return (
      <span className="flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-400 px-2.5 py-1 text-xs font-black text-stone-950">
        <Check /> Entregado
      </span>
    );
  }
  if (dif === null) {
    return (
      <span className="shrink-0 rounded-xl bg-amber-400/15 px-2.5 py-1 text-xs font-bold text-amber-300">
        Pendiente
      </span>
    );
  }
  if (Math.abs(dif) < 0.005) {
    return (
      <span className="shrink-0 rounded-xl bg-emerald-400/15 px-2.5 py-1 text-xs font-bold text-emerald-300">
        Cuadra
      </span>
    );
  }
  if (dif < 0) {
    return (
      <span className="shrink-0 rounded-xl bg-rose-400/15 px-2.5 py-1 text-xs font-bold text-rose-300">
        Faltante
      </span>
    );
  }
  return (
    <span className="shrink-0 rounded-xl bg-sky-400/15 px-2.5 py-1 text-xs font-bold text-sky-300">
      Excedente
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Componente                                                          */
/* ------------------------------------------------------------------ */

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
  const [montado, setMontado] = useState(false);

  const sincronizadoRef = useRef(false);

  useEffect(() => {
    setMontado(true);
  }, []);

  useEffect(() => {
    if (!abierto) {
      sincronizadoRef.current = false;
      setAvisoIndividual(null);
      setErrorLocal(null);
    }
  }, [abierto]);

  useEffect(() => {
    if (!abierto) return;
    const overflowPrevio = document.body.style.overflow;
    const paddingPrevio = document.body.style.paddingRight;
    const anchoBarra = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (anchoBarra > 0) document.body.style.paddingRight = `${anchoBarra}px`;
    return () => {
      document.body.style.overflow = overflowPrevio;
      document.body.style.paddingRight = paddingPrevio;
    };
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

  if (!abierto || !montado) return null;

  async function handleMarcarEntregadoPersona(cajaP: CajaPersonaItem) {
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

  const totalPersonas = listaAuditables.length;
  const entregadas = listaAuditables.filter((c) =>
    Boolean(entregadoIds[c.id]),
  ).length;
  const personasSinMonto = listaAuditables.filter((c) => {
    const raw = (recibidoInput[c.id] ?? "").trim();
    if (raw === "") return true;
    const num = Number(raw);
    return Number.isNaN(num) || num < 0;
  }).length;

  const faltanEntregas = personasSinMonto > 0;
  const cierreGeneralBloqueado =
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

  const mensajePie =
    mesasPendientesCount > 0
      ? `Hay ${mesasPendientesCount} ${
          mesasPendientesCount === 1
            ? "mesa ocupada o sucia"
            : "mesas ocupadas o sucias"
        }. Deben quedar disponibles para cerrar.`
      : faltanEntregas
        ? `Falta escribir el monto de ${personasSinMonto} ${
            personasSinMonto === 1 ? "persona" : "personas"
          }.`
        : "Todo listo. Ya puedes cerrar la caja.";

  const progreso = totalPersonas > 0 ? (entregadas / totalPersonas) * 100 : 0;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-cierre-jornada"
    >
      <div className="flex h-[96dvh] w-full max-w-[1500px] flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-stone-900 shadow-2xl sm:h-[92dvh] sm:rounded-3xl">
        <header className="shrink-0 border-b border-white/[0.08] px-4 pb-3 pt-4 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="titulo-cierre-jornada"
                className="text-xl font-black text-white sm:text-2xl"
              >
                Cierre de caja
              </h2>
              <p className="mt-0.5 text-sm text-stone-300">
                Por cada persona: cuenta el dinero que te entrega, escríbelo y
                toca <strong className="text-emerald-300">Entregado</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={onCerrarModal}
              disabled={procesandoGeneral}
              className="shrink-0 rounded-xl border border-white/15 bg-stone-950/70 px-4 py-2 text-sm font-bold text-stone-200 transition hover:bg-white/10 disabled:opacity-50"
            >
              Cerrar
            </button>
          </div>

          <div className="mt-3 flex items-center gap-3">
            <p className="shrink-0 text-sm font-semibold text-stone-200">
              {entregadas} de {totalPersonas}{" "}
              {totalPersonas === 1 ? "persona entregó" : "personas entregaron"}
            </p>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-emerald-400 transition-all duration-300"
                style={{ width: `${progreso}%` }}
              />
            </div>
            <span className="shrink-0 text-xs font-bold tabular-nums text-stone-400">
              {Math.round(progreso)}%
            </span>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          <div className="space-y-3">
            {avisoIndividual && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-2.5 text-sm font-bold text-emerald-200">
                <Check />
                <span>{avisoIndividual}</span>
              </div>
            )}

            {errorLocal && (
              <div className="rounded-2xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-sm font-bold text-rose-200">
                {errorLocal}
              </div>
            )}

            {mesasPendientesCount > 0 && (
              <div className="rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-2.5 text-sm font-semibold text-amber-200">
                Hay {mesasPendientesCount}{" "}
                {mesasPendientesCount === 1
                  ? "mesa ocupada o sucia"
                  : "mesas ocupadas o sucias"}
                . Deben estar disponibles para cerrar la caja general.
              </div>
            )}
          </div>

          <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start xl:grid-cols-[minmax(0,1fr)_390px]">
            <div>
              {cargandoPersonas ? (
                <div className="grid gap-4 md:grid-cols-2">
                  {[0, 1].map((i) => (
                    <div
                      key={i}
                      className="h-72 animate-pulse rounded-3xl bg-stone-950"
                    />
                  ))}
                </div>
              ) : (
                <div
                  className={`grid gap-4 ${
                    listaAuditables.length > 1 ? "md:grid-cols-2" : ""
                  }`}
                >
                  {listaAuditables.map((cajaP) => {
                    const metrica: MetricaPersona = metricasPorUsuario[
                      cajaP.usuarioId
                    ] ?? {
                      efectivoCobrado: 0,
                      qrCobrado: 0,
                      totalCobrado: 0,
                      egresosPersona: 0,
                      totalConInicial: Number(cajaP.montoInicial.toFixed(2)),
                      cobros: [],
                      egresos: [],
                    };

                    const aRendir = calcularEsperadoPersona(
                      cajaP.montoInicial,
                      metrica,
                    );

                    const rawRec = (recibidoInput[cajaP.id] ?? "").trim();
                    const numRec = rawRec === "" ? null : Number(rawRec);
                    const dif =
                      numRec !== null && !Number.isNaN(numRec)
                        ? Number((numRec - aRendir).toFixed(2))
                        : null;

                    const estaEntregado = Boolean(entregadoIds[cajaP.id]);
                    const estaExpandido =
                      expandidoUsuarioId === cajaP.usuarioId;
                    const info = perfilesInfo[cajaP.usuarioId];
                    const usuarioTxt = info?.username
                      ? `@${info.username}`
                      : `ID ${cajaP.usuarioId.slice(0, 4)}`;
                    const ventas = agruparPorPedido(metrica.cobros);

                    return (
                      <article
                        key={cajaP.id}
                        className={`flex min-w-0 flex-col gap-3 rounded-3xl border-2 p-4 transition ${
                          estaEntregado
                            ? "border-emerald-400/60 bg-emerald-950/30"
                            : "border-white/10 bg-stone-950"
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <Avatar
                            nombre={cajaP.nombre}
                            semilla={cajaP.usuarioId}
                            url={info?.fotoUrl ?? null}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-lg font-black text-white">
                              {cajaP.nombre}
                            </p>
                            <p className="truncate text-sm text-stone-400">
                              {usuarioTxt} · {nombreRol(cajaP.rol)}
                            </p>
                          </div>
                          <EtiquetaEstado entregado={estaEntregado} dif={dif} />
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandidoUsuarioId(
                              estaExpandido ? null : cajaP.usuarioId,
                            )
                          }
                          aria-expanded={estaExpandido}
                          className="inline-flex items-center gap-1.5 self-start rounded-lg text-sm font-bold text-amber-300 hover:text-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-400"
                        >
                          {estaExpandido
                            ? "Ocultar sus ventas"
                            : `Ver sus ventas (${ventas.length})`}
                          <Chevron abierto={estaExpandido} />
                        </button>

                        {estaExpandido && (
                          <div className="space-y-3 rounded-2xl border border-white/10 bg-stone-900 p-3">
                            {ventas.length === 0 &&
                              metrica.egresos.length === 0 && (
                                <p className="py-2 text-center text-sm text-stone-400">
                                  {cajaP.nombre} no tiene ventas en este turno.
                                </p>
                              )}

                            {ventas.length > 0 && (
                              <div>
                                <p className="mb-2 text-sm font-bold text-white">
                                  Ventas de {cajaP.nombre}
                                </p>
                                <ul className="max-h-52 divide-y divide-white/[0.07] overflow-y-auto overscroll-contain rounded-xl border border-white/[0.06] bg-stone-950">
                                  {ventas.map((v) => (
                                    <li
                                      key={v.id}
                                      className="flex items-center justify-between gap-3 px-3 py-2"
                                    >
                                      <div className="min-w-0">
                                        <p className="truncate text-sm font-bold text-white">
                                          {v.etiqueta}
                                        </p>
                                        <p className="text-xs text-stone-400">
                                          {formatHora(v.hora)} ·{" "}
                                          {v.partes
                                            .map(
                                              (p) =>
                                                `${nombreMetodo(p.metodo)} ${bs(p.monto)}`,
                                            )
                                            .join(" + ")}
                                        </p>
                                      </div>
                                      <span className="shrink-0 text-base font-black tabular-nums text-emerald-300">
                                        {bs(v.total)}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                                <p className="mt-2 text-xs text-stone-400">
                                  Efectivo {bs(metrica.efectivoCobrado)} · QR{" "}
                                  {bs(metrica.qrCobrado)}
                                </p>
                              </div>
                            )}

                            {metrica.egresos.length > 0 && (
                              <div>
                                <p className="mb-2 text-sm font-bold text-rose-300">
                                  Egresos descontados
                                </p>
                                <ul className="max-h-40 divide-y divide-white/[0.07] overflow-y-auto overscroll-contain rounded-xl border border-rose-500/20 bg-rose-950/30">
                                  {metrica.egresos.map((eg) => (
                                    <li
                                      key={eg.id}
                                      className="flex items-center justify-between gap-3 px-3 py-2"
                                    >
                                      <div className="min-w-0">
                                        <p className="truncate text-sm font-bold text-rose-200">
                                          {eg.motivo}
                                        </p>
                                        <p className="text-xs text-stone-400">
                                          {formatHora(eg.hora)}
                                        </p>
                                      </div>
                                      <span className="shrink-0 text-base font-black tabular-nums text-rose-300">
                                        − {bs(eg.monto)}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="rounded-2xl bg-stone-900 p-3.5">
                          <p className="text-sm font-semibold text-stone-300">
                            Debe entregar (a rendir)
                          </p>
                          <p className="mt-0.5 text-3xl font-black tabular-nums text-amber-300">
                            {bs(aRendir)}
                          </p>
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            <Pieza
                              etiqueta="Monto inicial"
                              valor={bs(cajaP.montoInicial)}
                            />
                            <span className="font-bold text-stone-500">+</span>
                            <Pieza
                              etiqueta="Ventas en efectivo"
                              valor={bs(metrica.efectivoCobrado)}
                              tono="text-emerald-300"
                            />
                            {metrica.egresosPersona > 0 && (
                              <>
                                <span className="font-bold text-stone-500">
                                  −
                                </span>
                                <Pieza
                                  etiqueta="Egresos"
                                  valor={bs(metrica.egresosPersona)}
                                  tono="text-rose-300"
                                />
                              </>
                            )}
                          </div>
                          <p className="mt-2.5 border-t border-white/[0.06] pt-2 text-xs text-sky-300">
                            Cobrado por QR: <b>{bs(metrica.qrCobrado)}</b>{" "}
                            <span className="text-stone-400">
                              (va al banco, no se entrega en mano)
                            </span>
                          </p>
                        </div>

                        <div className="flex flex-1 flex-col justify-between gap-3 rounded-2xl border border-white/[0.06] bg-stone-900/60 p-3.5">
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label
                                htmlFor={`recibido-${cajaP.id}`}
                                className="text-sm font-bold text-white"
                              >
                                Dinero que entrega (Bs)
                              </label>
                              <button
                                type="button"
                                onClick={() => {
                                  setRecibidoInput((prev) => ({
                                    ...prev,
                                    [cajaP.id]: String(aRendir),
                                  }));
                                  setEntregadoIds((prev) => ({
                                    ...prev,
                                    [cajaP.id]: false,
                                  }));
                                }}
                                className="text-xs font-bold text-amber-300 underline underline-offset-4 hover:text-amber-200"
                              >
                                Monto exacto ({bs(aRendir)})
                              </button>
                            </div>

                            <input
                              id={`recibido-${cajaP.id}`}
                              type="number"
                              inputMode="decimal"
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
                              onWheel={(e) => e.currentTarget.blur()}
                              onKeyDown={(e) => {
                                if (
                                  e.key === "ArrowUp" ||
                                  e.key === "ArrowDown"
                                )
                                  e.preventDefault();
                              }}
                              className="mt-2 h-12 w-full rounded-2xl border-2 border-amber-400/50 bg-stone-950 px-4 text-right text-2xl font-black tabular-nums text-white [appearance:textfield] placeholder:font-normal placeholder:text-stone-600 focus-visible:border-amber-300 focus-visible:outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                            />

                            {dif !== null && Math.abs(dif) >= 0.005 && (
                              <div className="mt-2.5">
                                {dif < 0 ? (
                                  <div className="space-y-1.5 rounded-2xl border border-rose-400/40 bg-rose-500/10 p-3">
                                    <p className="text-sm font-black text-rose-300">
                                      Faltan {bs(Math.abs(dif))}
                                    </p>
                                    <label className="block text-xs text-rose-100">
                                      Motivo (opcional)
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
                                        placeholder="Escribe el motivo si lo hay"
                                        className="mt-1 h-10 w-full rounded-xl border border-white/15 bg-stone-950 px-3 text-sm text-white placeholder:text-stone-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-300"
                                      />
                                    </label>
                                    <p className="text-[11px] text-stone-400">
                                      Vacío → «{MOTIVO_FALTANTE_DEFECTO}».
                                    </p>
                                  </div>
                                ) : (
                                  <div className="rounded-2xl border border-sky-400/40 bg-sky-500/10 p-3">
                                    <p className="text-sm font-black text-sky-300">
                                      Excedente de {bs(dif)}
                                    </p>
                                    <p className="text-xs text-stone-300">
                                      Entregó más de lo esperado. Se guarda como
                                      excedente.
                                    </p>
                                  </div>
                                )}
                              </div>
                            )}

                            {dif !== null && Math.abs(dif) < 0.005 && (
                              <p className="mt-2 text-xs font-bold text-emerald-300">
                                El monto cuadra exacto.
                              </p>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={guardandoCajaId === cajaP.id}
                            onClick={() =>
                              void handleMarcarEntregadoPersona(cajaP)
                            }
                            className={`flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-base font-black transition active:scale-[0.99] disabled:opacity-50 ${
                              estaEntregado
                                ? "border-2 border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                                : "bg-emerald-400 text-stone-950 hover:bg-emerald-300"
                            }`}
                          >
                            {guardandoCajaId === cajaP.id ? (
                              "Guardando…"
                            ) : estaEntregado ? (
                              <>
                                <Check /> Entregado y guardado
                              </>
                            ) : (
                              "Entregado"
                            )}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            <aside className="min-w-0 space-y-3 rounded-3xl border-2 border-white/10 bg-stone-950 p-4 lg:sticky lg:top-0">
              <h3 className="text-lg font-black text-white">
                Resumen general del turno
              </h3>

              {cargandoResumen || !resumenGeneral ? (
                <div className="h-56 animate-pulse rounded-2xl bg-stone-900" />
              ) : (
                <>
                  <div className="rounded-2xl border-2 border-emerald-400/40 bg-emerald-500/10 p-3.5">
                    <p className="text-sm font-bold text-emerald-300">
                      Efectivo esperado general
                    </p>
                    <p className="mt-0.5 break-words text-3xl font-black tabular-nums text-white">
                      {bs(resumenGeneral.efectivoEnCaja)}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <Pieza
                        etiqueta="Monto inicial"
                        valor={bs(resumenGeneral.montoInicial)}
                      />
                      <span className="font-bold text-stone-500">+</span>
                      <Pieza
                        etiqueta="Cobrado en efectivo"
                        valor={bs(resumenGeneral.efectivoCobrado)}
                        tono="text-emerald-300"
                      />
                      <span className="font-bold text-stone-500">−</span>
                      <Pieza
                        etiqueta="Egresos"
                        valor={bs(resumenGeneral.egresos)}
                        tono="text-rose-300"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="min-w-0 rounded-2xl border-2 border-sky-400/40 bg-sky-500/10 p-3">
                      <p className="text-sm font-bold text-sky-300">Total QR</p>
                      <p className="mt-0.5 break-words text-xl font-black tabular-nums text-white">
                        {bs(resumenGeneral.totalQr)}
                      </p>
                    </div>
                    <div className="min-w-0 rounded-2xl border-2 border-amber-400/40 bg-amber-400/10 p-3">
                      <p className="text-sm font-bold text-amber-300">
                        Total general
                      </p>
                      <p className="mt-0.5 break-words text-xl font-black tabular-nums text-white">
                        {bs(
                          resumenGeneral.efectivoEnCaja +
                            resumenGeneral.totalQr +
                            resumenGeneral.otrosCobrado,
                        )}
                      </p>
                    </div>
                  </div>

                  <div>
                    <p className="mb-2 text-sm font-bold text-stone-200">
                      Ventas por negocio
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="min-w-0 rounded-2xl border-2 border-orange-400/50 bg-orange-500/10 p-3">
                        <p className="text-sm font-black text-orange-300">
                          Churrasquería
                        </p>
                        <p className="mt-0.5 break-words text-xl font-black tabular-nums text-white">
                          {bs(resumenGeneral.churrasqueriaBs)}
                        </p>
                      </div>
                      <div className="min-w-0 rounded-2xl border-2 border-violet-400/50 bg-violet-500/10 p-3">
                        <p className="text-sm font-black text-violet-300">
                          Hamburguesería
                        </p>
                        <p className="mt-0.5 break-words text-xl font-black tabular-nums text-white">
                          {bs(resumenGeneral.hamburgueseriaBs)}
                        </p>
                      </div>
                    </div>
                    {resumenGeneral.bebidasCompartidasBs > 0 && (
                      <p className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-white/5 px-3 py-2 text-xs text-stone-300">
                        <span>Bebidas compartidas (50/50)</span>
                        <span className="font-black tabular-nums text-emerald-300">
                          {bs(resumenGeneral.bebidasCompartidasBs)}
                        </span>
                      </p>
                    )}
                  </div>
                </>
              )}
            </aside>
          </div>
        </div>

        <footer className="flex shrink-0 flex-col gap-3 border-t border-white/[0.08] bg-stone-900 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p
            className={`text-sm font-semibold ${
              cierreGeneralBloqueado ? "text-amber-300" : "text-emerald-300"
            }`}
          >
            {mensajePie}
          </p>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={onCerrarModal}
              disabled={procesandoGeneral}
              className="h-12 flex-1 rounded-2xl border border-white/15 px-6 text-sm font-bold text-stone-200 transition hover:bg-white/5 disabled:opacity-50 sm:flex-none"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={cierreGeneralBloqueado}
              onClick={() => void handleConfirmarGeneral()}
              className="h-12 flex-[2] rounded-2xl bg-rose-500 px-6 text-sm font-black text-white transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none"
            >
              {procesandoGeneral ? "Cerrando…" : "Confirmar cierre general"}
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
