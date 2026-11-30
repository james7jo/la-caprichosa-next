"use client";

/**
 * Guárdalo como: components/reportes/cuadre-hoy.tsx
 *
 * Lo primero que ve el administrador al cerrar: cuánto efectivo debe haber
 * en caja, cuánto entró por QR y cómo se reparte entre los dos negocios.
 */

import type { CierreCaja, DatosReporte } from "@/lib/reportes/consultas";
import { bs, formatHora } from "@/lib/reportes/utilidades";

type Metodo = "efectivo" | "qr" | "otros";
type Bolsa = Record<Metodo, number>;
type Clave = "churrasqueria" | "hamburgueseria" | "sinDetalle";

const vacio = (): Bolsa => ({ efectivo: 0, qr: 0, otros: 0 });
const r2 = (n: number) => Number(n.toFixed(2));
const suma = (b: Bolsa) => b.efectivo + b.qr + b.otros;

function claseMetodo(m: string): Metodo {
  const x = m.toLowerCase();
  if (x.includes("qr") || x.includes("transf")) return "qr";
  if (x === "" || x.includes("efectivo")) return "efectivo";
  return "otros";
}

export type Cuadre = {
  montoInicial: number;
  cobrado: Bolsa;
  egresos: number;
  efectivoEnCaja: number;
  totalVentas: number;
  propinas: number;
  cobrosMixtos: number;
  porNegocio: Record<Clave, Bolsa>;
  egresosPorNegocio: { churrasqueria: number; hamburgueseria: number };
};

/**
 * Cada venta puede pagarse en varios métodos (ej. parte efectivo y parte QR).
 * `v.porMetodo` ya trae cuánto fue por método. Para repartir entre negocios
 * se usa la proporción de la venta que corresponde a cada uno (`v.neg`),
 * así una venta mixta queda bien repartida en ambos ejes.
 */
export function calcularCuadre(
  datos: DatosReporte,
  cierreBase: CierreCaja | null,
): Cuadre {
  const cobrado = vacio();
  const porNegocio: Record<Clave, Bolsa> = {
    churrasqueria: vacio(),
    hamburgueseria: vacio(),
    sinDetalle: vacio(),
  };
  let propinas = 0;
  let cobrosMixtos = 0;

  for (const v of datos.ventas) {
    propinas += v.propina;
    if (v.monto <= 0.005) continue;
    if (v.metodos.length > 1) cobrosMixtos++;

    const metodos = vacio();
    for (const [m, monto] of Object.entries(v.porMetodo)) {
      metodos[claseMetodo(m)] += monto;
    }
    (Object.keys(metodos) as Metodo[]).forEach((k) => {
      cobrado[k] += metodos[k];
    });

    (["churrasqueria", "hamburgueseria", "sinDetalle"] as Clave[]).forEach(
      (n) => {
        const parte = v.neg[n] / v.monto;
        (Object.keys(metodos) as Metodo[]).forEach((k) => {
          porNegocio[n][k] += metodos[k] * parte;
        });
      },
    );
  }

  const egresosPorNegocio = { churrasqueria: 0, hamburgueseria: 0 };
  let egresos = 0;
  for (const e of datos.egresos) {
    egresos += e.monto;
    if (e.negocio !== "general") egresosPorNegocio[e.negocio] += e.monto;
  }

  const montoInicial = cierreBase?.montoInicial ?? 0;

  return {
    montoInicial,
    cobrado: {
      efectivo: r2(cobrado.efectivo),
      qr: r2(cobrado.qr),
      otros: r2(cobrado.otros),
    },
    egresos: r2(egresos),
    efectivoEnCaja: r2(montoInicial + cobrado.efectivo - egresos),
    totalVentas: r2(suma(cobrado)),
    propinas: r2(propinas),
    cobrosMixtos,
    porNegocio,
    egresosPorNegocio,
  };
}

/* ------------------------------------------------------------------ */
/* Vista                                                               */
/* ------------------------------------------------------------------ */

function Fila({
  etiqueta,
  valor,
  fuerte = false,
  tono = "text-stone-200",
}: {
  etiqueta: string;
  valor: string;
  fuerte?: boolean;
  tono?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-stone-400">{etiqueta}</span>
      <span
        className={`tabular-nums ${fuerte ? "font-bold text-white" : tono}`}
      >
        {valor}
      </span>
    </div>
  );
}

const NEGOCIOS_UI: { id: Clave; nombre: string; acento: string }[] = [
  { id: "churrasqueria", nombre: "Churrasquería", acento: "text-orange-300" },
  { id: "hamburgueseria", nombre: "Hamburguesería", acento: "text-sky-300" },
  {
    id: "sinDetalle",
    nombre: "Sin detalle de productos",
    acento: "text-stone-300",
  },
];

export function CuadreHoy({
  datos,
  cierreBase,
}: {
  datos: DatosReporte;
  cierreBase: CierreCaja | null;
}) {
  const c = calcularCuadre(datos, cierreBase);
  const contado = cierreBase?.efectivoContado ?? null;
  const difContado = contado !== null ? r2(contado - c.efectivoEnCaja) : null;

  const negocios = NEGOCIOS_UI.filter(
    (n) => n.id !== "sinDetalle" || suma(c.porNegocio.sinDetalle) > 0.005,
  );

  return (
    <section className="reporte-print space-y-3" aria-label="Cuadre de caja">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-1">
        <h1 className="text-xl font-bold text-white sm:text-2xl">
          Cuadre de caja
        </h1>
        <p className="text-xs text-stone-400">
          {cierreBase
            ? `Abierta ${formatHora(cierreBase.abiertoEn)}${
                cierreBase.cerradoEn
                  ? ` · cerrada ${formatHora(cierreBase.cerradoEn)}`
                  : " · aún abierta"
              }`
            : `Ventas de hoy desde las ${formatHora(datos.rango.desde)}`}
        </p>
      </div>

      {/* Lo que se cuenta con la cajera */}
      <div className="grid gap-3 md:grid-cols-2">
        <article className="rounded-3xl border border-emerald-400/25 bg-stone-900 p-5">
          <p className="text-sm font-medium text-emerald-300">
            Efectivo que debe haber en caja
          </p>
          <p className="mt-1 text-4xl font-black tabular-nums text-white sm:text-5xl">
            {bs(c.efectivoEnCaja)}
          </p>
          <div className="mt-4 space-y-1.5 border-t border-white/[0.08] pt-3">
            <Fila
              etiqueta={
                cierreBase
                  ? "Monto inicial"
                  : "Monto inicial (sin caja abierta)"
              }
              valor={bs(c.montoInicial)}
            />
            <Fila
              etiqueta="Cobrado en efectivo"
              valor={`+ ${bs(c.cobrado.efectivo)}`}
            />
            <Fila etiqueta="Egresos" valor={`− ${bs(c.egresos)}`} />
            {contado !== null && difContado !== null && (
              <div className="mt-2 space-y-1.5 border-t border-white/[0.08] pt-2.5">
                <Fila etiqueta="Contado por la cajera" valor={bs(contado)} />
                <Fila
                  etiqueta="Diferencia"
                  valor={
                    Math.abs(difContado) < 0.005
                      ? "Cuadrada"
                      : `${difContado > 0 ? "+" : "−"} ${bs(Math.abs(difContado))}`
                  }
                  tono={
                    Math.abs(difContado) < 0.005
                      ? "text-emerald-300"
                      : difContado < 0
                        ? "text-rose-300"
                        : "text-amber-300"
                  }
                />
              </div>
            )}
          </div>
        </article>

        <article className="rounded-3xl border border-sky-400/25 bg-stone-900 p-5">
          <p className="text-sm font-medium text-sky-300">Recibido por QR</p>
          <p className="mt-1 text-4xl font-black tabular-nums text-white sm:text-5xl">
            {bs(c.cobrado.qr)}
          </p>
          <div className="mt-4 space-y-1.5 border-t border-white/[0.08] pt-3">
            {c.cobrado.otros > 0.005 && (
              <Fila etiqueta="Otros métodos" valor={bs(c.cobrado.otros)} />
            )}
            <Fila etiqueta="Total vendido" valor={bs(c.totalVentas)} fuerte />
            <p className="text-xs leading-relaxed text-stone-500">
              Compara el QR con lo que muestra la app del banco.
              {c.cobrosMixtos > 0 &&
                ` ${c.cobrosMixtos} ${
                  c.cobrosMixtos === 1
                    ? "cobro fue mixto"
                    : "cobros fueron mixtos"
                } (parte en efectivo, parte en QR): cada parte ya está sumada donde corresponde.`}
            </p>
          </div>
        </article>
      </div>

      {/* Reparto por negocio */}
      <div className="rounded-3xl border border-white/[0.08] bg-stone-900/80 p-4 sm:p-5">
        <h2 className="text-sm font-bold text-white">Ventas por negocio</h2>
        <div
          className={`mt-3 grid gap-3 ${
            negocios.length > 2 ? "sm:grid-cols-3" : "sm:grid-cols-2"
          }`}
        >
          {negocios.map((n) => {
            const b = c.porNegocio[n.id];
            const egr = n.id === "sinDetalle" ? 0 : c.egresosPorNegocio[n.id];
            return (
              <div
                key={n.id}
                className="rounded-2xl border border-white/[0.06] bg-stone-950 p-4"
              >
                <p className={`text-sm font-semibold ${n.acento}`}>
                  {n.nombre}
                </p>
                <p className="mt-0.5 text-2xl font-black tabular-nums text-white">
                  {bs(r2(suma(b)))}
                </p>
                <div className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-3">
                  <Fila etiqueta="Efectivo" valor={bs(r2(b.efectivo))} />
                  <Fila etiqueta="QR" valor={bs(r2(b.qr))} />
                  {b.otros > 0.005 && (
                    <Fila etiqueta="Otros" valor={bs(r2(b.otros))} />
                  )}
                  {egr > 0.005 && (
                    <Fila
                      etiqueta="Egresos"
                      valor={`− ${bs(r2(egr))}`}
                      tono="text-rose-300"
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-stone-500">
          Las bebidas y sodas se reparten 50/50 entre los dos negocios.
          {c.egresos -
            c.egresosPorNegocio.churrasqueria -
            c.egresosPorNegocio.hamburgueseria >
            0.005 &&
            ` Egresos generales (sin negocio): ${bs(
              r2(
                c.egresos -
                  c.egresosPorNegocio.churrasqueria -
                  c.egresosPorNegocio.hamburgueseria,
              ),
            )}.`}
          {c.propinas > 0.005 &&
            ` Propinas registradas: ${bs(c.propinas)} (no incluidas en los montos de arriba).`}
        </p>
      </div>
    </section>
  );
}
