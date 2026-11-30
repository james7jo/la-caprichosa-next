"use client";

/**
 * UN SOLO ARCHIVO. Reemplaza el contenido de tu page.tsx de reportes.
 *
 * Pestaña 1 · Cierre de caja de hoy
 *   Arriba: efectivo, QR y total (todo unido), y lo mismo por separado para
 *   Churrasquería y Hamburguesería.
 *   Abajo: la tabla de ventas, igual de familiar que la pantalla PHP.
 *
 * Pestaña 2 · Reportes
 *   Tu reporte grande de siempre (otras fechas, ganancias, personal).
 */

import { useCallback, useEffect, useState } from "react";
import {
  SelectorRango,
  type SeleccionRango,
} from "@/components/reportes/selector-rango";
import { ReporteVentas } from "@/components/reportes/reporte-ventas";
import { ReportePersonal } from "@/components/reportes/reporte-personal";
import {
  cargarEstadoCaja,
  cargarReporte,
  nombreArchivoCsv,
  ventasACsv,
  type CierreCaja,
  type DatosReporte,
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

/* ================================================================== */
/* Utilidades                                                          */
/* ================================================================== */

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

/** Cuánto de una venta fue en efectivo / QR / otros (sirve para pagos mixtos) */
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
}
`;

function AvisoError({ texto }: { texto: string }) {
  return (
    <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
      No se pudo cargar el reporte: {texto}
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

/* ================================================================== */
/* Cálculo del cierre                                                  */
/* ================================================================== */

/**
 * Una venta puede pagarse parte en efectivo y parte en QR. `porMetodo` ya
 * dice cuánto fue por cada método; para repartir entre negocios se usa la
 * proporción que le toca a cada uno (`v.neg`). Las bebidas van 50/50.
 */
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
    egresos: r2(egresos),
    propinas: r2(propinas),
    efectivoEnCaja: r2(montoInicial + total.efectivo - egresos),
  };
}

/* ================================================================== */
/* Bloques de totales (arriba)                                         */
/* ================================================================== */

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
    <div className="min-w-0">
      <p className={`text-xs font-medium ${tono}`}>{etiqueta}</p>
      <p
        className={`mt-0.5 truncate font-black tabular-nums text-white ${
          grande ? "text-2xl sm:text-4xl" : "text-xl sm:text-2xl"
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
      className={`rounded-3xl border bg-stone-900 p-4 sm:p-5 ${
        grande ? "border-amber-400/30" : "border-white/[0.08]"
      }`}
    >
      <h2 className={`text-sm font-bold ${acento}`}>{titulo}</h2>
      <div className="mt-3 grid grid-cols-3 gap-3">
        <Cifra
          etiqueta="Efectivo"
          valor={bolsa.efectivo}
          tono="text-emerald-300"
          grande={grande}
        />
        <Cifra
          etiqueta="QR"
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
        <p className="mt-2 text-xs text-stone-500">
          Incluye {bs(r2(bolsa.otros))} en otros métodos de pago.
        </p>
      )}
      {pie}
    </section>
  );
}

/* ================================================================== */
/* Tabla de ventas (estilo PHP)                                        */
/* ================================================================== */

function PagoCelda({ v }: { v: Venta }) {
  const p = partesDePago(v);
  const mixto = v.metodos.length > 1;
  const nombre = mixto
    ? "MIXTO"
    : v.metodos.length === 0
      ? "EFECTIVO"
      : v.metodos[0].toUpperCase();
  return (
    <>
      <span className="font-semibold text-white">{nombre}</span>
      {mixto && (
        <span className="mt-0.5 block text-[11px] text-stone-400">
          Efectivo {bs(r2(p.efectivo))} | QR {bs(r2(p.qr))}
          {p.otros > 0.005 && ` | Otros ${bs(r2(p.otros))}`}
        </span>
      )}
    </>
  );
}

function TablaVentas({ datos }: { datos: DatosReporte }) {
  const ventas = datos.ventas;
  const asc = [...ventas].sort((a, b) => a.hora.localeCompare(b.hora));
  const numero = new Map(asc.map((v, i) => [v.id, i + 1]));

  const totales = vacio();
  ventas.forEach((v) => {
    const p = partesDePago(v);
    (Object.keys(p) as Metodo[]).forEach((k) => {
      totales[k] += p[k];
    });
  });

  const celda = "px-3 py-3 align-top";

  return (
    <section className="overflow-hidden rounded-3xl border border-white/[0.08] bg-stone-900/80">
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
        <h2 className="text-sm font-bold text-white">Detalle de ventas</h2>
        <span className="text-xs text-stone-400">
          {ventas.length} {ventas.length === 1 ? "venta" : "ventas"}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-white/[0.08] text-xs text-stone-400">
            <tr>
              <th className={`${celda} font-medium`}>N° venta</th>
              <th className={`${celda} font-medium`}>Fecha</th>
              <th className={`${celda} font-medium`}>Tipo orden</th>
              <th className={`${celda} font-medium`}>Tipo pago</th>
              <th className={`${celda} text-right font-medium`}>Total</th>
              <th className={`${celda} font-medium`}>Vendedor</th>
              <th className={`${celda} font-medium`}>Productos</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {ventas.map((v) => (
              <tr key={v.id} className="hover:bg-white/[0.03]">
                <td className={`${celda} tabular-nums text-stone-400`}>
                  {numero.get(v.id)}
                </td>
                <td className={`${celda} whitespace-nowrap text-stone-200`}>
                  {formatFechaHora(v.hora)}
                </td>
                <td className={`${celda} text-stone-200`}>{v.etiqueta}</td>
                <td className={celda}>
                  <PagoCelda v={v} />
                </td>
                <td
                  className={`${celda} whitespace-nowrap text-right font-bold tabular-nums text-white`}
                >
                  {r2(v.monto).toFixed(2)}
                </td>
                <td className={`${celda} text-stone-200`}>{v.mesero}</td>
                <td className={`${celda} text-xs text-stone-300`}>
                  {v.items.length === 0 ? (
                    <em className="text-stone-500">Sin productos vendidos</em>
                  ) : (
                    v.items.map((it) => (
                      <div key={it.id}>
                        - {it.nombre} x{it.cantidad} (Bs.{" "}
                        {it.subtotal.toFixed(2)})
                      </div>
                    ))
                  )}
                </td>
              </tr>
            ))}
            {ventas.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-10 text-center text-stone-500"
                >
                  Todavía no hay ventas hoy.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot className="border-t border-white/10 bg-white/[0.04] font-bold text-white">
            <tr>
              <td colSpan={4} className={`${celda} text-right`}>
                Total en efectivo:
              </td>
              <td className={`${celda} text-right tabular-nums`}>
                Bs. {r2(totales.efectivo).toFixed(2)}
              </td>
              <td colSpan={2} />
            </tr>
            <tr>
              <td colSpan={4} className={`${celda} text-right`}>
                Total en QR:
              </td>
              <td className={`${celda} text-right tabular-nums`}>
                Bs. {r2(totales.qr).toFixed(2)}
              </td>
              <td colSpan={2} />
            </tr>
            <tr className="bg-white/[0.04]">
              <td colSpan={4} className={`${celda} text-right`}>
                Total general:
              </td>
              <td className={`${celda} text-right tabular-nums`}>
                Bs. {r2(suma(totales)).toFixed(2)}
              </td>
              <td colSpan={2} />
            </tr>
            <tr>
              <td colSpan={4} className={`${celda} text-right`}>
                Cantidad de ventas:
              </td>
              <td className={`${celda} text-right tabular-nums`}>
                {ventas.length}
              </td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

/* ================================================================== */
/* Pestaña 1: Cierre de caja de hoy                                    */
/* ================================================================== */

function PestanaCierre() {
  const [datos, setDatos] = useState<DatosReporte | null>(null);
  const [caja, setCaja] = useState<CierreCaja | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const hoy = fechaBo(new Date());
      const [estado, reporte] = await Promise.all([
        cargarEstadoCaja().catch(() => null),
        cargarReporte({ desde: inicioDia(hoy), hasta: finDia(hoy) }),
      ]);
      // La caja de hoy: la abierta, o la última que se abrió hoy
      const cajaHoy =
        estado?.abierta ??
        estado?.recientes.find((c) => fechaBo(new Date(c.abiertoEn)) === hoy) ??
        null;
      setCaja(cajaHoy);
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

  const c = datos ? calcularCierre(datos, caja?.montoInicial ?? 0) : null;
  const sinDetalle = c ? suma(c.porNegocio.sinDetalle) : 0;

  return (
    <div className="reporte-print space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="text-xl font-bold text-white sm:text-2xl">
            Cierre de caja de hoy
          </h1>
          <p className="text-xs capitalize text-stone-400">
            {formatDiaLargo(new Date().toISOString())}
            {caja &&
              ` · caja abierta a las ${formatHora(caja.abiertoEn)} por ${caja.abiertoPor}${
                caja.cerradoEn
                  ? ` · cerrada a las ${formatHora(caja.cerradoEn)}`
                  : ""
              }`}
          </p>
        </div>
        <div className="no-print flex gap-2">
          <button
            type="button"
            onClick={() => void cargar()}
            disabled={cargando}
            className="h-10 rounded-xl border border-white/10 px-4 text-sm font-semibold text-stone-200 hover:bg-white/5 disabled:opacity-50"
          >
            {cargando ? "Actualizando…" : "Actualizar"}
          </button>
          <button
            type="button"
            onClick={exportarCsv}
            disabled={!datos || datos.ventas.length === 0}
            className="h-10 rounded-xl border border-white/10 px-4 text-sm font-semibold text-stone-200 hover:bg-white/5 disabled:opacity-40"
          >
            Excel
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-10 rounded-xl bg-amber-400 px-4 text-sm font-bold text-stone-950 hover:bg-amber-300"
          >
            Imprimir
          </button>
        </div>
      </div>

      {error && <AvisoError texto={error} />}
      {cargando && !datos && <Esqueleto />}

      {datos && c && (
        <>
          {/* 1. Todo unido */}
          <BloqueTotales
            titulo="Todo unido"
            acento="text-white"
            bolsa={c.total}
            grande
            pie={
              <div className="mt-4 border-t border-white/[0.08] pt-3 text-sm">
                <p className="text-stone-400">
                  Efectivo que debe haber en caja:{" "}
                  <span className="text-lg font-black tabular-nums text-emerald-300">
                    {bs(c.efectivoEnCaja)}
                  </span>
                </p>
                <p className="mt-1 text-xs text-stone-500">
                  Monto inicial {bs(caja?.montoInicial ?? 0)} + efectivo cobrado{" "}
                  {bs(r2(c.total.efectivo))} − egresos {bs(c.egresos)}.
                  {c.propinas > 0.005 &&
                    ` Propinas aparte (no incluidas): ${bs(c.propinas)}.`}
                </p>
              </div>
            }
          />

          {/* 2. Cada negocio por separado */}
          <div className="grid gap-3 md:grid-cols-2">
            <BloqueTotales
              titulo="Churrasquería"
              acento="text-orange-300"
              bolsa={c.porNegocio.churrasqueria}
            />
            <BloqueTotales
              titulo="Hamburguesería"
              acento="text-sky-300"
              bolsa={c.porNegocio.hamburgueseria}
            />
          </div>

          <p className="px-1 text-xs leading-relaxed text-stone-500">
            Las bebidas y sodas se reparten 50/50 entre los dos negocios.
            {sinDetalle > 0.005 &&
              ` Hay ${bs(r2(sinDetalle))} cobrados sin detalle de productos: están en "Todo unido", pero no en ningún negocio.`}
          </p>

          {/* 3. Tabla como la de PHP */}
          <TablaVentas datos={datos} />
        </>
      )}
    </div>
  );
}

/* ================================================================== */
/* Pestaña 2: Reportes (el reporte grande de siempre)                  */
/* ================================================================== */

function PestanaReportes() {
  const [datos, setDatos] = useState<DatosReporte | null>(null);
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
      setDatos(await cargarReporte(rango));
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

  return (
    <>
      <SelectorRango value={seleccion} onChange={aplicar} />

      <div className="no-print grid grid-cols-2 gap-1.5 rounded-2xl border border-white/[0.07] bg-stone-900/80 p-1.5">
        {(
          [
            ["ventas", "Ventas y ganancias"],
            ["personal", "Personal"],
          ] as const
        ).map(([id, texto]) => (
          <button
            key={id}
            type="button"
            onClick={() => setVista(id)}
            className={`h-11 rounded-xl text-xs font-bold transition sm:text-sm ${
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

      {datos &&
        (vista === "ventas" ? (
          <ReporteVentas
            datos={datos}
            modo="rango"
            actualizando={cargando}
            onActualizar={actualizar}
          />
        ) : (
          <ReportePersonal datos={datos} />
        ))}
    </>
  );
}

/* ================================================================== */
/* Página                                                              */
/* ================================================================== */

export default function AdminReportesPage() {
  const [tab, setTab] = useState<"cierre" | "reportes">("cierre");

  return (
    <main className="mx-auto w-full max-w-6xl space-y-3 px-2 py-3 sm:space-y-4 sm:px-6 sm:py-6">
      <style>{CSS_IMPRESION}</style>

      <div
        role="tablist"
        aria-label="Secciones"
        className="no-print grid grid-cols-2 gap-1.5 rounded-2xl border border-white/[0.07] bg-stone-900/80 p-1.5"
      >
        {(
          [
            ["cierre", "Cierre de caja"],
            ["reportes", "Reportes"],
          ] as const
        ).map(([id, texto]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`h-12 rounded-xl text-sm font-bold transition ${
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
