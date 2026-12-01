"use client";

import { useMemo, useState } from "react";

export type CobroReporte = {
  id: string;
  pedido_id: string;
  mesero_id?: string | null;
  registrado_por?: string | null;
  validado_por?: string | null;
  metodo: "efectivo" | "qr" | string;
  monto: number;
  propina?: number | null;
  created_at?: string | null;
};

export type DetalleReporte = {
  id: string;
  pedido_id: string;
  nombre_item: string;
  cantidad: number;
  subtotal: number;
  categoria?: string | null;
};

export type PedidoReporte = {
  id: string;
  origen: string;
  estado: string;
  mesa_id?: string | null;
  mesero_id?: string | null;
  cliente_nombre?: string | null;
  total: number;
  created_at?: string | null;
};

export type PerfilReporte = {
  id: string;
  nombre: string;
  username?: string | null;
  rol?: string | null;
};

// Opcional: si se pasa, el reporte muestra "Mesa 5" en vez de un código raro.
export type MesaReporte = {
  id: string;
  numero?: number | null;
  nombre?: string | null;
};

type ResumenPersona = {
  personaId: string;
  nombre: string;
  efectivoCobrado: number;
  qrCobrado: number;
  propinas: number;
  totalCobrado: number;
  totalARendir: number;
  atendioYCobroMismo: number;
  relevosCobro: number;
};

function bs(valor: number): string {
  return `Bs ${valor.toLocaleString("es-BO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function claveDiaBolivia(iso?: string | null): string {
  const fecha = iso ? new Date(iso) : new Date();
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/La_Paz",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(fecha);
}

function etiquetaDia(clave: string, hoy: string): string {
  const fecha = new Date(`${clave}T12:00:00-04:00`);
  const texto = new Intl.DateTimeFormat("es-BO", {
    timeZone: "America/La_Paz",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(fecha);
  const bonito = texto.charAt(0).toUpperCase() + texto.slice(1);
  return clave === hoy ? `HOY · ${bonito}` : bonito;
}

function horaBolivia(iso?: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("es-BO", {
    timeZone: "America/La_Paz",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

function clasificarLineaNegocio(nombreItem: string, categoria?: string | null) {
  const texto = `${categoria || ""} ${nombreItem}`.toLowerCase();
  if (
    texto.includes("bebida") ||
    texto.includes("soda") ||
    texto.includes("gaseosa") ||
    texto.includes("refresco") ||
    texto.includes("jugo") ||
    texto.includes("cerveza")
  ) {
    return "bebidas";
  }
  if (
    texto.includes("hamburguesa") ||
    texto.includes("burger") ||
    texto.includes("alita") ||
    texto.includes("papas")
  ) {
    return "hamburgueseria";
  }
  return "churrasqueria";
}

export function ReporteTrazabilidadPersona({
  pedidos,
  cobros,
  detalles,
  perfiles,
  mesas = [],
  fondosInicialesPorPersona = {},
}: {
  pedidos: PedidoReporte[];
  cobros: CobroReporte[];
  detalles: DetalleReporte[];
  perfiles: PerfilReporte[];
  mesas?: MesaReporte[];
  fondosInicialesPorPersona?: Record<string, number>;
}) {
  const hoy = claveDiaBolivia(new Date().toISOString());

  const diasDisponibles = useMemo(() => {
    const setDias = new Set<string>([hoy]);
    for (const c of cobros) {
      if (c.created_at) setDias.add(claveDiaBolivia(c.created_at));
    }
    return Array.from(setDias).sort((a, b) => b.localeCompare(a));
  }, [cobros, hoy]);

  const [diaSeleccionado, setDiaSeleccionado] = useState<string>(
    diasDisponibles[0] || hoy,
  );

  const mapaPerfiles = useMemo(() => {
    const m = new Map<string, PerfilReporte>();
    for (const p of perfiles) m.set(p.id, p);
    return m;
  }, [perfiles]);

  const mapaMesas = useMemo(() => {
    const m = new Map<string, MesaReporte>();
    for (const mesa of mesas) m.set(mesa.id, mesa);
    return m;
  }, [mesas]);

  const pedidosValidosById = useMemo(() => {
    const m = new Map<string, PedidoReporte>();
    for (const p of pedidos) {
      if (p.estado !== "cancelado") m.set(p.id, p);
    }
    return m;
  }, [pedidos]);

  const cobrosDelDia = useMemo(() => {
    return cobros.filter((c) => {
      if (!pedidosValidosById.has(c.pedido_id)) return false;
      return claveDiaBolivia(c.created_at) === diaSeleccionado;
    });
  }, [cobros, pedidosValidosById, diaSeleccionado]);

  const detallesPorPedido = useMemo(() => {
    const m = new Map<string, DetalleReporte[]>();
    for (const d of detalles) {
      const arr = m.get(d.pedido_id) ?? [];
      arr.push(d);
      m.set(d.pedido_id, arr);
    }
    return m;
  }, [detalles]);

  const resumenLineas = useMemo(() => {
    const pedidosCobradosIds = new Set(cobrosDelDia.map((c) => c.pedido_id));
    let churrasqueria = 0;
    let hamburgueseria = 0;
    let bebidasTotal = 0;

    for (const pid of pedidosCobradosIds) {
      const items = detallesPorPedido.get(pid) ?? [];
      for (const it of items) {
        const sub = Number(it.subtotal || 0);
        const linea = clasificarLineaNegocio(it.nombre_item, it.categoria);
        if (linea === "bebidas") bebidasTotal += sub;
        else if (linea === "hamburgueseria") hamburgueseria += sub;
        else churrasqueria += sub;
      }
    }

    return {
      churrasqueria,
      hamburgueseria,
      bebidasTotal,
      bebidasMitadA: bebidasTotal * 0.5,
      bebidasMitadB: bebidasTotal * 0.5,
    };
  }, [cobrosDelDia, detallesPorPedido]);

  const resumenPersonas = useMemo<ResumenPersona[]>(() => {
    const mapa = new Map<string, ResumenPersona>();

    for (const c of cobrosDelDia) {
      const ped = pedidosValidosById.get(c.pedido_id);
      const cobradorId =
        c.registrado_por ||
        c.validado_por ||
        c.mesero_id ||
        ped?.mesero_id ||
        "sin-usuario";
      const atendioId = ped?.mesero_id || c.mesero_id || cobradorId;

      const actual = mapa.get(cobradorId) ?? {
        personaId: cobradorId,
        nombre:
          mapaPerfiles.get(cobradorId)?.nombre ||
          (cobradorId === "sin-usuario" ? "Sin asignar" : "Personal"),
        efectivoCobrado: 0,
        qrCobrado: 0,
        propinas: 0,
        totalCobrado: 0,
        totalARendir: 0,
        atendioYCobroMismo: 0,
        relevosCobro: 0,
      };

      const monto = Number(c.monto || 0);
      const propina = Number(c.propina || 0);

      if (c.metodo === "qr") {
        actual.qrCobrado += monto;
      } else {
        actual.efectivoCobrado += monto;
      }

      actual.propinas += propina;
      actual.totalCobrado += monto + propina;

      if (String(atendioId) === String(cobradorId)) {
        actual.atendioYCobroMismo += 1;
      } else {
        actual.relevosCobro += 1;
      }

      const fondo = Number(fondosInicialesPorPersona[cobradorId] || 0);
      // Efectivo + propinas cobradas + fondo inicial
      actual.totalARendir = fondo + actual.efectivoCobrado + actual.propinas;

      mapa.set(cobradorId, actual);
    }

    return Array.from(mapa.values()).sort(
      (a, b) => b.totalCobrado - a.totalCobrado,
    );
  }, [
    cobrosDelDia,
    pedidosValidosById,
    mapaPerfiles,
    fondosInicialesPorPersona,
  ]);

  const propinasGrupalesDia = useMemo(
    () => cobrosDelDia.reduce((s, c) => s + Number(c.propina || 0), 0),
    [cobrosDelDia],
  );

  const totalesDia = useMemo(() => {
    let efectivo = 0;
    let qr = 0;
    for (const c of cobrosDelDia) {
      const monto = Number(c.monto || 0);
      if (c.metodo === "qr") qr += monto;
      else efectivo += monto;
    }
    return { efectivo, qr, total: efectivo + qr };
  }, [cobrosDelDia]);

  const trazabilidadMovimientos = useMemo(() => {
    const ordenados = [...cobrosDelDia].sort((a, b) =>
      String(b.created_at || "").localeCompare(String(a.created_at || "")),
    );

    return ordenados.map((c) => {
      const ped = pedidosValidosById.get(c.pedido_id);
      const atendioId = ped?.mesero_id || c.mesero_id || null;
      const cobroId = c.registrado_por || c.validado_por || atendioId;
      const nombreAtendio = atendioId
        ? mapaPerfiles.get(atendioId)?.nombre || "Personal"
        : "Sin asignar";
      const nombreCobro = cobroId
        ? mapaPerfiles.get(cobroId)?.nombre || "Personal"
        : "Sin asignar";
      const esRelevo = Boolean(
        atendioId && cobroId && String(atendioId) !== String(cobroId),
      );

      let destino: string;
      let esLlevar = false;
      if (!ped) {
        destino = `Pedido ${c.pedido_id.slice(0, 8)}`;
      } else if (!ped.mesa_id || ped.origen === "llevar") {
        esLlevar = true;
        destino = ped.cliente_nombre
          ? `Para llevar · ${ped.cliente_nombre}`
          : "Para llevar";
      } else {
        const mesa = mapaMesas.get(ped.mesa_id);
        destino =
          mesa?.nombre ||
          (mesa?.numero != null ? `Mesa ${mesa.numero}` : "Mesa");
      }

      return {
        id: c.id,
        destino,
        esLlevar,
        hora: horaBolivia(c.created_at),
        metodo: c.metodo,
        monto: Number(c.monto || 0),
        propina: Number(c.propina || 0),
        nombreAtendio,
        nombreCobro,
        esRelevo,
      };
    });
  }, [cobrosDelDia, pedidosValidosById, mapaPerfiles, mapaMesas]);

  const hayCobros = cobrosDelDia.length > 0;

  return (
    <div className="space-y-8">
      {/* 1. ELEGIR EL DÍA */}
      <section className="rounded-3xl border border-white/10 bg-stone-900/90 p-5 sm:p-6">
        <label
          htmlFor="dia-reporte"
          className="block text-lg font-black text-white sm:text-xl"
        >
          📅 ¿Qué día quieres revisar?
        </label>
        <select
          id="dia-reporte"
          value={diaSeleccionado}
          onChange={(e) => setDiaSeleccionado(e.target.value)}
          className="mt-3 w-full rounded-2xl border-2 border-amber-400/60 bg-stone-950 px-4 py-4 text-lg font-extrabold text-white sm:text-xl"
        >
          {diasDisponibles.map((d) => (
            <option key={d} value={d}>
              {etiquetaDia(d, hoy)}
            </option>
          ))}
        </select>
      </section>

      {/* 2. RESUMEN GRANDE DEL DÍA */}
      <section className="space-y-3">
        <h2 className="text-xl font-black text-white sm:text-2xl">
          💰 Resumen del día
        </h2>

        <div className="rounded-3xl border-2 border-emerald-400/50 bg-emerald-950/30 p-6 text-center">
          <p className="text-base font-bold text-emerald-200 sm:text-lg">
            Total cobrado hoy (sin propinas)
          </p>
          <p className="mt-2 text-5xl font-black tabular-nums text-emerald-300 sm:text-6xl">
            {bs(totalesDia.total)}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-3xl border border-white/10 bg-stone-900/80 p-5">
            <p className="text-base font-bold text-stone-300">💵 En efectivo</p>
            <p className="mt-1 text-3xl font-black tabular-nums text-white">
              {bs(totalesDia.efectivo)}
            </p>
          </div>
          <div className="rounded-3xl border border-white/10 bg-stone-900/80 p-5">
            <p className="text-base font-bold text-stone-300">📱 Por QR</p>
            <p className="mt-1 text-3xl font-black tabular-nums text-sky-300">
              {bs(totalesDia.qr)}
            </p>
          </div>
          <div className="rounded-3xl border border-amber-400/30 bg-amber-950/20 p-5">
            <p className="text-base font-bold text-amber-200">
              🙏 Propinas del equipo
            </p>
            <p className="mt-1 text-3xl font-black tabular-nums text-amber-300">
              {bs(propinasGrupalesDia)}
            </p>
          </div>
        </div>
      </section>

      {/* 3. VENTAS POR TIPO DE PRODUCTO */}
      <section className="space-y-3">
        <h2 className="text-xl font-black text-white sm:text-2xl">
          🍖 ¿Cuánto se vendió de cada cosa?
        </h2>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-3xl border border-white/10 bg-stone-900/80 p-5">
            <p className="text-lg font-bold text-stone-200">🥩 Churrasquería</p>
            <p className="mt-1 text-3xl font-black tabular-nums text-white">
              {bs(resumenLineas.churrasqueria)}
            </p>
          </div>
          <div className="rounded-3xl border border-white/10 bg-stone-900/80 p-5">
            <p className="text-lg font-bold text-stone-200">
              🍔 Hamburguesería
            </p>
            <p className="mt-1 text-3xl font-black tabular-nums text-white">
              {bs(resumenLineas.hamburgueseria)}
            </p>
          </div>
          <div className="rounded-3xl border border-amber-400/30 bg-amber-950/20 p-5">
            <p className="text-lg font-bold text-amber-200">
              🥤 Bebidas y sodas
            </p>
            <p className="mt-1 text-3xl font-black tabular-nums text-emerald-300">
              {bs(resumenLineas.bebidasTotal)}
            </p>
            <p className="mt-3 rounded-xl bg-black/25 px-3 py-2 text-base text-stone-200">
              Se reparte mitad y mitad:
              <br />
              <strong className="text-white">
                {bs(resumenLineas.bebidasMitadA)}
              </strong>{" "}
              para cada lado
            </p>
          </div>
        </div>
      </section>

      {/* 4. CUENTAS POR PERSONA */}
      <section className="space-y-3">
        <h2 className="text-xl font-black text-white sm:text-2xl">
          👤 Cuentas de cada persona
        </h2>
        <p className="text-base text-stone-300">
          Esto es lo que cada persona cobró y el dinero que debe entregar al
          cerrar.
        </p>

        {resumenPersonas.length === 0 ? (
          <div className="rounded-3xl border border-white/10 bg-stone-900/80 p-8 text-center">
            <p className="text-lg font-bold text-stone-300">
              No hay cobros registrados en este día.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {resumenPersonas.map((p) => {
              const fondo = Number(fondosInicialesPorPersona[p.personaId] || 0);
              return (
                <article
                  key={p.personaId}
                  className="space-y-4 rounded-3xl border border-white/10 bg-stone-900/90 p-5 sm:p-6"
                >
                  <h3 className="text-2xl font-black text-white">{p.nombre}</h3>

                  <div className="rounded-2xl border-2 border-amber-400/60 bg-amber-400/10 p-4 text-center">
                    <p className="text-base font-bold text-amber-200">
                      DINERO QUE DEBE ENTREGAR
                    </p>
                    <p className="mt-1 text-4xl font-black tabular-nums text-amber-300">
                      {bs(p.totalARendir)}
                    </p>
                  </div>

                  <dl className="divide-y divide-white/10 text-base sm:text-lg">
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-stone-300">
                        Dinero con el que empezó
                      </dt>
                      <dd className="font-black tabular-nums text-white">
                        {bs(fondo)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-stone-300">💵 Cobró en efectivo</dt>
                      <dd className="font-black tabular-nums text-emerald-300">
                        {bs(p.efectivoCobrado)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-stone-300">🙏 Propinas</dt>
                      <dd className="font-black tabular-nums text-amber-300">
                        {bs(p.propinas)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-stone-300">
                        📱 Cobró por QR{" "}
                        <span className="block text-sm text-stone-400">
                          (ya está en la cuenta, no se entrega)
                        </span>
                      </dt>
                      <dd className="font-black tabular-nums text-sky-300">
                        {bs(p.qrCobrado)}
                      </dd>
                    </div>
                  </dl>

                  {p.relevosCobro > 0 ? (
                    <p className="rounded-2xl bg-rose-500/15 px-4 py-3 text-base font-bold text-rose-200">
                      ⚠️ Cobró {p.relevosCobro}{" "}
                      {p.relevosCobro === 1 ? "cuenta" : "cuentas"} de mesas que
                      atendió otra persona.
                    </p>
                  ) : (
                    <p className="rounded-2xl bg-emerald-500/10 px-4 py-3 text-base font-bold text-emerald-200">
                      ✅ Solo cobró las mesas que atendió.
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. LISTA DE COBROS: QUIÉN ATENDIÓ Y QUIÉN COBRÓ */}
      <section className="space-y-3">
        <h2 className="text-xl font-black text-white sm:text-2xl">
          🧾 Todos los cobros del día
        </h2>
        <p className="text-base text-stone-300">
          Aquí ves quién atendió cada pedido y quién lo cobró.
        </p>

        {!hayCobros ? (
          <div className="rounded-3xl border border-white/10 bg-stone-900/80 p-8 text-center">
            <p className="text-lg font-bold text-stone-300">
              Todavía no hay cobros en este día.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {trazabilidadMovimientos.map((m) => (
              <div
                key={m.id}
                className={`rounded-3xl border p-4 sm:p-5 ${
                  m.esRelevo
                    ? "border-rose-400/50 bg-rose-950/25"
                    : "border-white/10 bg-stone-900/80"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xl font-black text-white">
                      {m.esLlevar ? "🛍️ " : "🍽️ "}
                      {m.destino}
                    </p>
                    {m.hora && (
                      <p className="mt-0.5 text-base text-stone-400">
                        A las {m.hora}
                      </p>
                    )}
                  </div>

                  <div className="text-right">
                    <p className="text-2xl font-black tabular-nums text-emerald-300">
                      {bs(m.monto)}
                    </p>
                    <p className="text-base font-bold text-stone-300">
                      {m.metodo === "qr"
                        ? "📱 Pagó por QR"
                        : "💵 Pagó en efectivo"}
                    </p>
                    {m.propina > 0 && (
                      <p className="text-base font-bold text-amber-300">
                        + {bs(m.propina)} de propina
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2 text-base sm:grid-cols-2 sm:text-lg">
                  <p className="rounded-xl bg-black/25 px-3 py-2 text-stone-300">
                    Atendió:{" "}
                    <strong className="text-white">{m.nombreAtendio}</strong>
                  </p>
                  <p className="rounded-xl bg-black/25 px-3 py-2 text-stone-300">
                    Cobró:{" "}
                    <strong className="text-amber-300">{m.nombreCobro}</strong>
                  </p>
                </div>

                {m.esRelevo && (
                  <p className="mt-3 text-base font-extrabold text-rose-200">
                    ⚠️ Lo cobró otra persona (relevo)
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
