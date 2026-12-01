"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  SelectorRango,
  type SeleccionRango,
} from "@/components/reportes/selector-rango";
import { ReporteVentas } from "@/components/reportes/reporte-ventas";
import { ReportePersonal } from "@/components/reportes/reporte-personal";
import {
  calcularMontoInicialEfectivo,
  cargarEstadoCaja,
  cargarReporte,
  nombreArchivoCsv,
  ventasACsv,
  type CierreCaja,
  type DatosReporte,
  type Egreso,
  type Venta,
} from "@/lib/reportes/consultas";
import {
  bs,
  fechaBo,
  finDia,
  formatDiaLargo,
  formatFechaHora,
  formatHora,
  inicioDia,
  rangoPreset,
  type Rango,
} from "@/lib/reportes/utilidades";

type Metodo = "efectivo" | "qr" | "otros";
type Bolsa = Record<Metodo, number>;
type Clave = "churrasqueria" | "hamburgueseria" | "sinDetalle";

const r2 = (n: number) => Number(n.toFixed(2));
const vacio = (): Bolsa => ({ efectivo: 0, qr: 0, otros: 0 });
const suma = (b: Bolsa) => b.efectivo + b.qr + b.otros;

function claseMetodo(m: string): Metodo {
  const x = m.toLowerCase();
  if (x.includes("qr") || x.includes("transf")) return "qr";
  if (x === "" || x.includes("efectivo")) return "efectivo";
  return "otros";
}

function partesDePago(v: Venta): Bolsa {
  const b = vacio();
  for (const [m, monto] of Object.entries(v.porMetodo)) {
    b[claseMetodo(m)] += monto;
  }
  return b;
}

const CSS_IMPRESION = `
@media print {
  nav, header, aside, .no-print { display: none !important; }
  body, main { background: #fff !important; }
  .reporte-print, .reporte-print * {
    color: #111 !important;
    background: transparent !important;
    border-color: #bbb !important;
    box-shadow: none !important;
  }
  .no-corte { break-inside: avoid; }
}
`;

function AvisoError({ texto }: { texto: string }) {
  return (
    <div className="rounded-2xl border-2 border-rose-500/40 bg-rose-500/10 px-5 py-4 text-base font-bold text-rose-200 sm:text-lg">
      ⚠️ No se pudo cargar el reporte: {texto}
      <span className="mt-1 block text-base font-normal text-rose-100/80">
        Toca el botón &quot;Actualizar&quot; para intentar de nuevo.
      </span>
    </div>
  );
}

function Esqueleto() {
  return (
    <div className="space-y-3">
      <div className="h-40 animate-pulse rounded-3xl border border-white/10 bg-stone-900/60" />
      <div className="grid gap-3 md:grid-cols-2">
        <div className="h-28 animate-pulse rounded-3xl border border-white/10 bg-stone-900/60" />
        <div className="h-28 animate-pulse rounded-3xl border border-white/10 bg-stone-900/60" />
      </div>
      <div className="h-64 animate-pulse rounded-3xl border border-white/10 bg-stone-900/60" />
    </div>
  );
}

function calcularCierre(datos: DatosReporte, montoInicial: number) {
  const total = vacio();
  const porNegocio: Record<Clave, Bolsa> = {
    churrasqueria: vacio(),
    hamburgueseria: vacio(),
    sinDetalle: vacio(),
  };
  let propinas = 0;

  for (const v of datos.ventas) {
    propinas += v.propina;
    if (v.monto <= 0.005) continue;
    const partes = partesDePago(v);
    (Object.keys(partes) as Metodo[]).forEach((k) => {
      total[k] += partes[k];
    });
    (Object.keys(porNegocio) as Clave[]).forEach((n) => {
      const proporcion = v.neg[n] / v.monto;
      (Object.keys(partes) as Metodo[]).forEach((k) => {
        porNegocio[n][k] += partes[k] * proporcion;
      });
    });
  }

  const egresos = datos.egresos.reduce((a, e) => a + e.monto, 0);

  return {
    total,
    porNegocio,
    montoInicial: r2(montoInicial),
    egresos: r2(egresos),
    propinas: r2(propinas),
    efectivoEnCaja: r2(montoInicial + total.efectivo - egresos),
  };
}

function Cifra({
  etiqueta,
  valor,
  tono,
  grande = false,
}: {
  etiqueta: string;
  valor: number;
  tono: string;
  grande?: boolean;
}) {
  return (
    <div className="min-w-0 rounded-2xl bg-black/20 px-4 py-3">
      <p className={`text-base font-bold sm:text-lg ${tono}`}>{etiqueta}</p>
      <p
        className={`mt-1 break-words font-black tabular-nums text-white ${
          grande ? "text-3xl sm:text-4xl" : "text-2xl sm:text-3xl"
        }`}
      >
        {bs(r2(valor))}
      </p>
    </div>
  );
}

function BloqueTotales({
  titulo,
  acento,
  bolsa,
  grande = false,
  pie,
}: {
  titulo: string;
  acento: string;
  bolsa: Bolsa;
  grande?: boolean;
  pie?: React.ReactNode;
}) {
  return (
    <section
      className={`no-corte rounded-3xl border bg-stone-900 p-5 sm:p-6 ${
        grande ? "border-2 border-amber-400/50" : "border-white/[0.08]"
      }`}
    >
      <h2 className={`text-xl font-black sm:text-2xl ${acento}`}>{titulo}</h2>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Cifra
          etiqueta="💵 Efectivo"
          valor={bolsa.efectivo}
          tono="text-emerald-300"
          grande={grande}
        />
        <Cifra
          etiqueta="📱 QR"
          valor={bolsa.qr}
          tono="text-sky-300"
          grande={grande}
        />
        <Cifra
          etiqueta="Total"
          valor={suma(bolsa)}
          tono="text-amber-300"
          grande={grande}
        />
      </div>
      {bolsa.otros > 0.005 && (
        <p className="mt-3 text-base text-stone-300">
          Incluye {bs(r2(bolsa.otros))} pagados de otras formas.
        </p>
      )}
      {pie}
    </section>
  );
}

function PagoCelda({ v }: { v: Venta }) {
  const p = partesDePago(v);
  const mixto = v.metodos.length > 1;

  let nombre: string;
  if (mixto) {
    nombre = "Pago mixto";
  } else if (v.metodos.length === 0) {
    nombre = "💵 Efectivo";
  } else {
    const clase = claseMetodo(v.metodos[0]);
    if (clase === "efectivo") nombre = "💵 Efectivo";
    else if (clase === "qr") nombre = "📱 QR";
    else nombre = v.metodos[0];
  }

  return (
    <>
      <span className="font-black text-white">{nombre}</span>
      {mixto && (
        <span className="mt-1 block text-base text-stone-300">
          Efectivo {bs(r2(p.efectivo))} · QR {bs(r2(p.qr))}
          {p.otros > 0.005 && ` · Otros ${bs(r2(p.otros))}`}
        </span>
      )}
    </>
  );
}

function LineaResumen({
  etiqueta,
  valor,
  tono = "text-white",
  detalle,
}: {
  etiqueta: string;
  valor: string;
  tono?: string;
  detalle?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
      <div className="min-w-0">
        <p className="text-lg font-bold text-stone-200 sm:text-xl">
          {etiqueta}
        </p>
        {detalle && <p className="text-base text-stone-400">{detalle}</p>}
      </div>
      <p className={`text-2xl font-black tabular-nums sm:text-3xl ${tono}`}>
        {valor}
      </p>
    </div>
  );
}

function TablaVentas({
  datos,
  hoyBo,
  montoInicial,
  egresos,
}: {
  datos: DatosReporte;
  hoyBo: string;
  montoInicial: number;
  egresos: Egreso[];
}) {
  const ventas = datos.ventas.filter(
    (v) => !hoyBo || fechaBo(new Date(v.hora)) === hoyBo,
  );
  const egresosDia = egresos.filter(
    (e) => !hoyBo || fechaBo(new Date(e.hora)) === hoyBo,
  );

  const asc = [...ventas].sort(
    (a, b) => Date.parse(a.hora) - Date.parse(b.hora),
  );
  const numero = new Map(asc.map((v, i) => [v.id, i + 1]));

  const totales = vacio();
  ventas.forEach((v) => {
    const p = partesDePago(v);
    (Object.keys(p) as Metodo[]).forEach((k) => {
      totales[k] += p[k];
    });
  });

  const totalEgresosDia = egresosDia.reduce(
    (acc, e) => acc + Number(e.monto || 0),
    0,
  );
  const efectivoNetoCaja = montoInicial + totales.efectivo - totalEgresosDia;

  return (
    <section className="space-y-4">
      <div className="px-1">
        <h2 className="text-xl font-black text-white sm:text-2xl">
          🧾 Todas las ventas del día
        </h2>
        <p className="mt-1 text-base text-stone-300">
          {hoyBo || fechaBo(new Date())} · {ventas.length}{" "}
          {ventas.length === 1 ? "venta" : "ventas"} · {egresosDia.length}{" "}
          {egresosDia.length === 1 ? "salida de dinero" : "salidas de dinero"}
        </p>
      </div>

      {/* RESUMEN DE LA CAJA */}
      <div className="no-corte rounded-3xl border-2 border-emerald-400/40 bg-stone-900 p-5 sm:p-6">
        <h3 className="text-xl font-black text-emerald-300 sm:text-2xl">
          💰 Resumen de la caja del día
        </h3>
        <div className="mt-2 divide-y divide-white/10">
          <LineaResumen
            etiqueta="Dinero con el que se abrió la caja"
            detalle="Fondo para dar cambio"
            valor={`Bs ${r2(montoInicial).toFixed(2)}`}
            tono="text-sky-300"
          />
          <LineaResumen
            etiqueta="💵 Ventas en efectivo"
            valor={`Bs ${r2(totales.efectivo).toFixed(2)}`}
            tono="text-emerald-300"
          />
          <LineaResumen
            etiqueta="📱 Ventas por QR"
            detalle="Ya está en la cuenta, no es dinero en caja"
            valor={`Bs ${r2(totales.qr).toFixed(2)}`}
            tono="text-sky-300"
          />
          <LineaResumen
            etiqueta="Salidas de dinero (egresos)"
            detalle={
              egresosDia.length > 0
                ? egresosDia
                    .map((e) => `${e.motivo} (Bs ${r2(e.monto).toFixed(2)})`)
                    .join(" · ")
                : "No hubo salidas hoy"
            }
            valor={`− Bs ${r2(totalEgresosDia).toFixed(2)}`}
            tono="text-rose-300"
          />
        </div>

        <div className="mt-3 rounded-2xl border-2 border-emerald-400/60 bg-emerald-500/10 p-4 text-center">
          <p className="text-base font-bold text-emerald-200 sm:text-lg">
            EFECTIVO QUE DEBE HABER EN CAJA
          </p>
          <p className="mt-1 text-4xl font-black tabular-nums text-emerald-300 sm:text-5xl">
            Bs {r2(efectivoNetoCaja).toFixed(2)}
          </p>
          <p className="mt-1 text-base text-stone-300">
            Dinero inicial + efectivo cobrado − salidas
          </p>
        </div>

        <div className="mt-3 divide-y divide-white/10">
          <LineaResumen
            etiqueta="Total vendido (todo junto)"
            valor={`Bs ${r2(suma(totales)).toFixed(2)}`}
          />
          <LineaResumen
            etiqueta="Cantidad de ventas"
            valor={String(ventas.length)}
          />
        </div>
      </div>

      {/* LISTA DE VENTAS */}
      {ventas.length === 0 ? (
        <div className="rounded-3xl border border-white/10 bg-stone-900/80 p-8 text-center">
          <p className="text-lg font-bold text-stone-300">
            No hay ventas registradas en este día (
            {hoyBo || fechaBo(new Date())}).
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {ventas.map((v) => (
            <article
              key={v.id}
              className="no-corte rounded-3xl border border-white/10 bg-stone-900/80 p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xl font-black text-white sm:text-2xl">
                    Venta N° {numero.get(v.id)}
                  </p>
                  <p className="mt-0.5 text-base text-stone-400">
                    {formatFechaHora(v.hora)}
                  </p>
                </div>
                <p className="text-3xl font-black tabular-nums text-emerald-300">
                  Bs {r2(v.monto).toFixed(2)}
                </p>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2 text-base sm:grid-cols-3 sm:text-lg">
                <p className="rounded-xl bg-black/25 px-3 py-2 text-stone-300">
                  Pedido: <strong className="text-white">{v.etiqueta}</strong>
                </p>
                <p className="rounded-xl bg-black/25 px-3 py-2 text-stone-300">
                  Pago: <PagoCelda v={v} />
                </p>
                <p className="rounded-xl bg-black/25 px-3 py-2 text-stone-300">
                  Atendió: <strong className="text-white">{v.mesero}</strong>
                </p>
              </div>

              <div className="mt-3 rounded-2xl bg-black/20 px-4 py-3">
                <p className="text-base font-bold text-amber-300">
                  Lo que se vendió:
                </p>
                {v.items.length === 0 ? (
                  <p className="mt-1 text-base italic text-stone-400">
                    Sin detalle de productos
                  </p>
                ) : (
                  <ul className="mt-1 space-y-1 text-base text-stone-200 sm:text-lg">
                    {v.items.map((it) => (
                      <li
                        key={it.id}
                        className="flex flex-wrap justify-between gap-x-3"
                      >
                        <span>
                          {it.cantidad} × {it.nombre}
                        </span>
                        <span className="font-bold tabular-nums text-white">
                          Bs {it.subtotal.toFixed(2)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function obtenerCorteReinicioDia(
  cierres: CierreCaja[],
  diaBo: string,
): { corteMs: number; etiquetaReinicio: string | null } {
  const cierresDelDia = cierres.filter(
    (c) => Boolean(c.cerradoEn) && fechaBo(new Date(c.cerradoEn!)) === diaBo,
  );
  if (cierresDelDia.length === 0) {
    return { corteMs: 0, etiquetaReinicio: null };
  }

  let ultimoCierre = cierresDelDia[0];
  for (const c of cierresDelDia) {
    if (Date.parse(c.cerradoEn!) > Date.parse(ultimoCierre.cerradoEn!)) {
      ultimoCierre = c;
    }
  }

  return {
    corteMs: Date.parse(ultimoCierre.cerradoEn!),
    etiquetaReinicio: `La caja se cerró a las ${formatHora(ultimoCierre.cerradoEn!)}: las cuentas volvieron a 0`,
  };
}

function TrazabilidadPorPersona({
  datos,
  montoInicialTotal,
  diaInicial,
}: {
  datos: DatosReporte;
  montoInicialTotal: number;
  diaInicial?: string;
}) {
  const dias = useMemo(() => {
    const s = new Set<string>([diaInicial || fechaBo(new Date())]);
    for (const v of datos.ventas) {
      if (v.hora) s.add(fechaBo(new Date(v.hora)));
    }
    return Array.from(s).sort((a, b) => b.localeCompare(a));
  }, [datos.ventas, diaInicial]);

  const [diaFiltro, setDiaFiltro] = useState<string>(
    diaInicial || dias[0] || fechaBo(new Date()),
  );

  // Cuando cambia el día que viene de afuera, nos movemos a ese día.
  useEffect(() => {
    if (diaInicial) setDiaFiltro(diaInicial);
  }, [diaInicial]);

  // Si el día elegido ya no existe en la lista, volvemos al primero.
  useEffect(() => {
    if (!dias.includes(diaFiltro)) setDiaFiltro(dias[0]);
  }, [dias, diaFiltro]);

  const { corteMs, etiquetaReinicio } = useMemo(
    () => obtenerCorteReinicioDia(datos.cierres ?? [], diaFiltro),
    [datos.cierres, diaFiltro],
  );

  // Solo movimientos del día seleccionado posteriores al último cierre de caja del día
  const ventasDia = useMemo(() => {
    return datos.ventas.filter((v) => {
      if (diaFiltro && fechaBo(new Date(v.hora)) !== diaFiltro) return false;
      if (corteMs > 0 && Date.parse(v.hora) <= corteMs) return false;
      return true;
    });
  }, [datos.ventas, diaFiltro, corteMs]);

  const resumenOperadores = useMemo(() => {
    const mapa = new Map<
      string,
      {
        persona: string;
        efectivo: number;
        qr: number;
        propinas: number;
        totalCobrado: number;
        relevos: number;
      }
    >();

    for (const v of ventasDia) {
      const partes = partesDePago(v);
      const cobroRegistro = v as unknown as {
        cobradoPor?: string | null;
        cajero?: string | null;
      };
      const quienCobro =
        cobroRegistro.cobradoPor ||
        cobroRegistro.cajero ||
        v.mesero ||
        "Personal";
      const quienAtendio = v.mesero || quienCobro;
      const esRelevo =
        quienAtendio.trim().toLowerCase() !== quienCobro.trim().toLowerCase();

      const actual = mapa.get(quienCobro) ?? {
        persona: quienCobro,
        efectivo: 0,
        qr: 0,
        propinas: 0,
        totalCobrado: 0,
        relevos: 0,
      };

      actual.efectivo += partes.efectivo;
      actual.qr += partes.qr;
      actual.propinas += Number(v.propina || 0);
      actual.totalCobrado += Number(v.monto || 0) + Number(v.propina || 0);
      if (esRelevo) actual.relevos += 1;

      mapa.set(quienCobro, actual);
    }

    return Array.from(mapa.values()).sort(
      (a, b) => b.totalCobrado - a.totalCobrado,
    );
  }, [ventasDia]);

  const propinasGrupales = useMemo(
    () => ventasDia.reduce((s, v) => s + Number(v.propina || 0), 0),
    [ventasDia],
  );

  return (
    <section className="space-y-5 rounded-3xl border-2 border-amber-400/40 bg-stone-900/90 p-5 sm:p-6">
      {/* Encabezado y selector de día */}
      <div className="space-y-3 border-b border-white/[0.08] pb-4">
        <h2 className="text-xl font-black text-amber-300 sm:text-2xl">
          👤 Cuentas de cada empleado
        </h2>
        <p className="text-base text-stone-300 sm:text-lg">
          Lo que cada persona cobró y el dinero que debe entregar.
        </p>

        <div>
          <label
            htmlFor="dia-empleados"
            className="block text-base font-bold text-white sm:text-lg"
          >
            📅 Día que estás viendo
          </label>
          <select
            id="dia-empleados"
            value={diaFiltro}
            onChange={(e) => setDiaFiltro(e.target.value)}
            className="mt-2 w-full rounded-2xl border-2 border-amber-400/60 bg-stone-950 px-4 py-3.5 text-lg font-extrabold text-white sm:max-w-md sm:text-xl"
          >
            {dias.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        {etiquetaReinicio && (
          <p className="rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3 text-base font-bold text-emerald-200">
            ✅ {etiquetaReinicio}
          </p>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-2xl bg-amber-400/10 px-4 py-3">
            <p className="text-base font-bold text-amber-200">
              🙏 Propinas del equipo
            </p>
            <p className="text-3xl font-black tabular-nums text-amber-300">
              {bs(r2(propinasGrupales))}
            </p>
          </div>
          <div className="rounded-2xl bg-sky-400/10 px-4 py-3">
            <p className="text-base font-bold text-sky-200">
              Dinero con el que se abrió la caja
            </p>
            <p className="text-3xl font-black tabular-nums text-sky-300">
              {bs(r2(montoInicialTotal))}
            </p>
          </div>
        </div>
      </div>

      {/* Tarjetas por persona */}
      {resumenOperadores.length === 0 ? (
        <div className="rounded-2xl bg-black/20 p-6 text-center">
          <p className="text-lg font-bold text-stone-300">
            Todavía no hay cobros registrados
            {corteMs > 0 ? " desde el último cierre de caja" : " en este día"}.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {resumenOperadores.map((op) => {
            const totalRendir = r2(op.efectivo + op.propinas);
            return (
              <article
                key={op.persona}
                className="no-corte space-y-4 rounded-3xl border border-white/10 bg-stone-950/60 p-5"
              >
                <h3 className="text-2xl font-black text-white">{op.persona}</h3>

                <div className="rounded-2xl border-2 border-amber-400/60 bg-amber-400/10 p-4 text-center">
                  <p className="text-base font-bold text-amber-200">
                    DINERO QUE DEBE ENTREGAR
                  </p>
                  <p className="mt-1 text-4xl font-black tabular-nums text-amber-300">
                    {bs(totalRendir)}
                  </p>
                  <p className="mt-1 text-base text-stone-300">
                    Efectivo + propinas
                  </p>
                </div>

                <dl className="divide-y divide-white/10 text-base sm:text-lg">
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-stone-300">💵 Cobró en efectivo</dt>
                    <dd className="font-black tabular-nums text-emerald-300">
                      {bs(r2(op.efectivo))}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-stone-300">🙏 Propinas</dt>
                    <dd className="font-black tabular-nums text-amber-300">
                      {bs(r2(op.propinas))}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-stone-300">
                      📱 Cobró por QR
                      <span className="block text-base text-stone-400">
                        (ya está en la cuenta, no se entrega)
                      </span>
                    </dt>
                    <dd className="font-black tabular-nums text-sky-300">
                      {bs(r2(op.qr))}
                    </dd>
                  </div>
                </dl>

                {op.relevos > 0 ? (
                  <p className="rounded-2xl bg-rose-500/15 px-4 py-3 text-base font-bold text-rose-200">
                    ⚠️ Cobró {op.relevos}{" "}
                    {op.relevos === 1 ? "cuenta" : "cuentas"} de mesas que
                    atendió otra persona.
                  </p>
                ) : (
                  <p className="rounded-2xl bg-emerald-500/10 px-4 py-3 text-base font-bold text-emerald-200">
                    ✅ Solo cobró lo que atendió.
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Quién atendió y quién cobró */}
      <div className="space-y-3 border-t border-white/[0.08] pt-4">
        <h3 className="text-lg font-black text-white sm:text-xl">
          🧾 Quién atendió y quién cobró
        </h3>

        {ventasDia.length === 0 ? (
          <p className="text-base text-stone-400">
            No hay cobros para mostrar.
          </p>
        ) : (
          <div className="max-h-[32rem] space-y-2 overflow-y-auto pr-1">
            {ventasDia.map((v) => {
              const cobroRegistro = v as unknown as {
                cobradoPor?: string | null;
                cajero?: string | null;
              };
              const quienCobro =
                cobroRegistro.cobradoPor ||
                cobroRegistro.cajero ||
                v.mesero ||
                "Personal";
              const quienAtendio = v.mesero || quienCobro;
              const esRelevo =
                quienAtendio.trim().toLowerCase() !==
                quienCobro.trim().toLowerCase();

              return (
                <div
                  key={v.id}
                  className={`rounded-2xl border p-4 ${
                    esRelevo
                      ? "border-rose-400/50 bg-rose-950/25"
                      : "border-white/10 bg-black/20"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="text-lg font-black text-white sm:text-xl">
                      {v.etiqueta}
                    </p>
                    <p className="text-xl font-black tabular-nums text-emerald-300 sm:text-2xl">
                      {bs(r2(v.monto))}
                    </p>
                  </div>
                  <p className="mt-1 text-base text-stone-300 sm:text-lg">
                    Atendió:{" "}
                    <strong className="text-white">{quienAtendio}</strong> ·
                    Cobró:{" "}
                    <strong className="text-amber-300">{quienCobro}</strong>
                  </p>
                  {esRelevo && (
                    <p className="mt-1 text-base font-extrabold text-rose-200">
                      ⚠️ Lo cobró otra persona (relevo)
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

function PestanaCierre() {
  const [datos, setDatos] = useState<DatosReporte | null>(null);
  const [caja, setCaja] = useState<CierreCaja | null>(null);
  const [montoInicialTotal, setMontoInicialTotal] = useState<number>(0);
  const [hoyBo, setHoyBo] = useState<string>("");
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const hoy = fechaBo(new Date());
      setHoyBo(hoy);
      const [estado, reporte] = await Promise.all([
        cargarEstadoCaja().catch(() => null),
        cargarReporte({ desde: inicioDia(hoy), hasta: finDia(hoy) }),
      ]);
      const cajaHoy =
        estado?.abierta ??
        estado?.recientes.find((c) => fechaBo(new Date(c.abiertoEn)) === hoy) ??
        null;
      const inicialHoy =
        estado?.montoInicialTotal ??
        calcularMontoInicialEfectivo(reporte.cierres, hoy);

      setCaja(cajaHoy);
      setMontoInicialTotal(inicialHoy);
      setDatos(reporte);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "No se pudo cargar el reporte.",
      );
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  function exportarCsv() {
    if (!datos) return;
    const url = URL.createObjectURL(
      new Blob([ventasACsv(datos)], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = nombreArchivoCsv(datos);
    a.click();
    URL.revokeObjectURL(url);
  }

  const c = datos ? calcularCierre(datos, montoInicialTotal) : null;
  const sinDetalle = c ? suma(c.porNegocio.sinDetalle) : 0;

  return (
    <div className="reporte-print space-y-5">
      <div className="space-y-3 px-1">
        <div>
          <h1 className="text-3xl font-black text-white sm:text-4xl">
            Cierre de caja de hoy
          </h1>
          <p className="mt-1 text-base capitalize text-stone-300 sm:text-lg">
            {hoyBo ? formatDiaLargo(inicioDia(hoyBo)) : "Hora Bolivia"}
          </p>
          {caja && (
            <p className="mt-1 text-base text-stone-400 sm:text-lg">
              Caja abierta a las {formatHora(caja.abiertoEn)} por{" "}
              {caja.abiertoPor}
              {caja.cerradoEn
                ? ` · cerrada a las ${formatHora(caja.cerradoEn)}`
                : ""}
            </p>
          )}
        </div>

        <div className="no-print grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => void cargar()}
            disabled={cargando}
            className="h-14 rounded-2xl border-2 border-white/20 px-4 text-lg font-bold text-stone-100 hover:bg-white/5 disabled:opacity-50"
          >
            {cargando ? "⏳ Actualizando…" : "🔄 Actualizar"}
          </button>
          <button
            type="button"
            onClick={exportarCsv}
            disabled={!datos || datos.ventas.length === 0}
            className="h-14 rounded-2xl border-2 border-white/20 px-4 text-lg font-bold text-stone-100 hover:bg-white/5 disabled:opacity-40"
          >
            📊 Descargar Excel
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-14 rounded-2xl bg-amber-400 px-4 text-lg font-black text-stone-950 hover:bg-amber-300"
          >
            🖨️ Imprimir
          </button>
        </div>
      </div>

      {error && <AvisoError texto={error} />}
      {cargando && !datos && <Esqueleto />}

      {datos && c && (
        <>
          {/* 1. Resumen grande del día */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="no-corte rounded-3xl border border-sky-400/30 bg-sky-500/10 p-5">
              <p className="text-base font-bold text-sky-200 sm:text-lg">
                Dinero con el que se abrió la caja
              </p>
              <p className="mt-1 text-3xl font-black tabular-nums text-white sm:text-4xl">
                {bs(c.montoInicial)}
              </p>
              <p className="mt-1 text-base text-sky-100/80">
                Fondo para dar cambio
              </p>
            </div>

            <div className="no-corte rounded-3xl border border-emerald-400/30 bg-emerald-500/10 p-5">
              <p className="text-base font-bold text-emerald-200 sm:text-lg">
                Vendido hoy
              </p>
              <p className="mt-1 text-3xl font-black tabular-nums text-white sm:text-4xl">
                {bs(suma(c.total))}
              </p>
              <p className="mt-1 text-base text-emerald-100/80">
                Efectivo {bs(c.total.efectivo)} · QR {bs(c.total.qr)}
              </p>
            </div>

            <div className="no-corte rounded-3xl border border-rose-400/30 bg-rose-500/10 p-5">
              <p className="text-base font-bold text-rose-200 sm:text-lg">
                Salidas de dinero hoy (egresos)
              </p>
              <p className="mt-1 text-3xl font-black tabular-nums text-white sm:text-4xl">
                {bs(c.egresos)}
              </p>
              <p className="mt-1 text-base text-rose-100/80">
                {datos.egresos.length}{" "}
                {datos.egresos.length === 1 ? "salida" : "salidas"} descontadas
              </p>
            </div>
          </div>

          {/* 2. Total general + efectivo que debe haber */}
          <BloqueTotales
            titulo="💰 Total del día (todo junto)"
            acento="text-white"
            bolsa={c.total}
            grande
            pie={
              <div className="mt-5 space-y-3 border-t border-white/[0.08] pt-4">
                <div className="rounded-2xl border-2 border-emerald-400/60 bg-emerald-500/10 p-4 text-center">
                  <p className="text-base font-bold text-emerald-200 sm:text-lg">
                    EFECTIVO QUE DEBE HABER EN CAJA
                  </p>
                  <p className="mt-1 text-4xl font-black tabular-nums text-emerald-300 sm:text-5xl">
                    {bs(c.efectivoEnCaja)}
                  </p>
                </div>
                <p className="text-base leading-relaxed text-stone-300 sm:text-lg">
                  Se calcula así: dinero inicial{" "}
                  <strong className="text-sky-300">{bs(c.montoInicial)}</strong>{" "}
                  + efectivo cobrado{" "}
                  <strong className="text-emerald-300">
                    {bs(r2(c.total.efectivo))}
                  </strong>{" "}
                  − salidas{" "}
                  <strong className="text-rose-300">{bs(c.egresos)}</strong>.
                  {c.propinas > 0.005 &&
                    ` Las propinas (${bs(c.propinas)}) van aparte y no están incluidas.`}
                </p>
              </div>
            }
          />

          {/* 3. Cuentas por empleado */}
          <TrazabilidadPorPersona
            datos={datos}
            montoInicialTotal={c.montoInicial}
            diaInicial={hoyBo}
          />

          {/* 4. Por negocio */}
          <div className="grid gap-3 md:grid-cols-2">
            <BloqueTotales
              titulo="🥩 Churrasquería"
              acento="text-orange-300"
              bolsa={c.porNegocio.churrasqueria}
            />
            <BloqueTotales
              titulo="🍔 Hamburguesería"
              acento="text-sky-300"
              bolsa={c.porNegocio.hamburgueseria}
            />
          </div>

          <p className="px-1 text-base leading-relaxed text-stone-400">
            Las bebidas y sodas se reparten mitad y mitad entre los dos
            negocios.
            {sinDetalle > 0.005 &&
              ` Hay ${bs(r2(sinDetalle))} cobrados sin detalle de productos: están en el total del día, pero no en ningún negocio.`}
          </p>

          {/* 5. Todas las ventas */}
          <TablaVentas
            datos={datos}
            hoyBo={hoyBo}
            montoInicial={c.montoInicial}
            egresos={datos.egresos}
          />
        </>
      )}
    </div>
  );
}

function PestanaReportes() {
  const [datos, setDatos] = useState<DatosReporte | null>(null);
  const [cajaActiva, setCajaActiva] = useState<CierreCaja | null>(null);
  const [montoInicialTotal, setMontoInicialTotal] = useState<number>(0);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<SeleccionRango>(() => ({
    preset: "hoy",
    rango: rangoPreset("hoy", new Date()),
    etiqueta: "Hoy",
  }));
  const [vista, setVista] = useState<"ventas" | "personal">("ventas");

  const cargar = useCallback(async (rango: Rango) => {
    setCargando(true);
    setError(null);
    try {
      const [estado, reporte] = await Promise.all([
        cargarEstadoCaja().catch(() => null),
        cargarReporte(rango),
      ]);
      const fechaRef = fechaBo(new Date(rango.desde));
      const inicialRango =
        reporte.cierres.length > 0
          ? calcularMontoInicialEfectivo(reporte.cierres, fechaRef)
          : (estado?.montoInicialTotal ?? 0);

      setCajaActiva(estado?.abierta ?? reporte.cierres[0] ?? null);
      setMontoInicialTotal(inicialRango);
      setDatos(reporte);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "No se pudo cargar el reporte.",
      );
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar(seleccion.rango);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const aplicar = useCallback(
    (s: SeleccionRango) => {
      setSeleccion(s);
      void cargar(s.rango);
    },
    [cargar],
  );

  function actualizar() {
    const rango =
      seleccion.preset === "personalizado"
        ? seleccion.rango
        : rangoPreset(seleccion.preset, new Date());
    setSeleccion({ ...seleccion, rango });
    void cargar(rango);
  }

  function irHoy() {
    const rango = rangoPreset("hoy", new Date());
    const s: SeleccionRango = { preset: "hoy", rango, etiqueta: "Hoy" };
    setSeleccion(s);
    void cargar(rango);
  }

  const cajaConTotalInicial: CierreCaja | null = cajaActiva
    ? { ...cajaActiva, montoInicial: montoInicialTotal }
    : montoInicialTotal > 0
      ? {
          id: "inicial-rango",
          usuarioId: null,
          jornadaId: null,
          abiertoPorId: null,
          abiertoPor: "Caja",
          cerradoPorId: null,
          cerradoPor: null,
          estado: "abierto",
          abiertoEn: seleccion.rango.desde,
          cerradoEn: null,
          montoInicial: montoInicialTotal,
          totalVentas: 0,
          totalParrilla: 0,
          totalHamburguesas: 0,
          totalEgresos: 0,
          efectivoEsperado: null,
          efectivoContado: null,
          diferencia: null,
          observaciones: null,
        }
      : null;

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <p className="px-1 text-lg font-black text-white sm:text-xl">
          📅 ¿Qué fechas quieres revisar?
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <SelectorRango value={seleccion} onChange={aplicar} />
          </div>
          <button
            type="button"
            onClick={irHoy}
            disabled={cargando}
            className="no-print h-14 rounded-2xl border-2 border-amber-400/50 bg-amber-400/10 px-5 text-lg font-extrabold text-amber-200 hover:bg-amber-400/20 disabled:opacity-50"
          >
            Ver hoy ({fechaBo(new Date())})
          </button>
        </div>
      </div>

      <div className="no-print grid grid-cols-2 gap-2 rounded-3xl border border-white/[0.07] bg-stone-900/80 p-2">
        {(
          [
            ["ventas", "💰 Ventas y ganancias"],
            ["personal", "👥 Personal"],
          ] as const
        ).map(([id, texto]) => (
          <button
            key={id}
            type="button"
            onClick={() => setVista(id)}
            className={`h-14 rounded-2xl text-base font-black transition sm:text-lg ${
              vista === id
                ? "bg-white text-stone-950"
                : "text-stone-300 hover:bg-white/5"
            }`}
          >
            {texto}
          </button>
        ))}
      </div>

      {error && <AvisoError texto={error} />}
      {cargando && !datos && <Esqueleto />}

      {datos && (
        <div className="space-y-5">
          <TrazabilidadPorPersona
            datos={datos}
            montoInicialTotal={montoInicialTotal}
            diaInicial={fechaBo(new Date(seleccion.rango.desde))}
          />

          {vista === "ventas" ? (
            <ReporteVentas
              datos={datos}
              modo="rango"
              cierre={cajaConTotalInicial}
              actualizando={cargando}
              onActualizar={actualizar}
            />
          ) : (
            <ReportePersonal datos={datos} />
          )}
        </div>
      )}
    </div>
  );
}

export default function AdminReportesPage() {
  const [tab, setTab] = useState<"cierre" | "reportes">("cierre");

  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 px-3 py-4 sm:px-6 sm:py-6">
      <style>{CSS_IMPRESION}</style>

      <div
        role="tablist"
        aria-label="Secciones"
        className="no-print grid grid-cols-2 gap-2 rounded-3xl border border-white/[0.07] bg-stone-900/80 p-2"
      >
        {(
          [
            ["cierre", "🧮 Cierre de caja"],
            ["reportes", "📈 Reportes"],
          ] as const
        ).map(([id, texto]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`h-16 rounded-2xl text-lg font-black transition sm:text-xl ${
              tab === id
                ? "bg-amber-400 text-stone-950"
                : "text-stone-300 hover:bg-white/5"
            }`}
          >
            {texto}
          </button>
        ))}
      </div>

      {tab === "cierre" ? <PestanaCierre /> : <PestanaReportes />}
    </main>
  );
}
