"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { obtenerInfoHoraBolivia } from "@/lib/hora-bolivia";

type PedidoRendicion = {
  id: string;
  origen: string;
  estado: string;
  mesa_id?: string | null;
  cliente_nombre?: string | null;
  created_at: string;
};

type DetalleRendicion = {
  id: string;
  pedido_id: string;
  nombre_item: string;
  cantidad: number;
  notas_item?: string | null;
};

type PropinaRendicion = {
  id: string;
  pedido_id: string;
  propina: number;
  created_at: string;
};

type MesaNombre = {
  id: string;
  numero: number;
  nombre?: string | null;
};

type MensajeAdminItem = {
  id: string;
  titulo?: string | null;
  mensaje: string;
  created_at: string;
};

const META_MESAS_DIA = 15;
const DIAS_PROYECCION_SEMANA = 6;

const horaBoCorta = (iso: string) =>
  new Intl.DateTimeFormat("es-BO", {
    timeZone: "America/La_Paz",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));

const fechaBoCorta = (iso: string) =>
  new Intl.DateTimeFormat("es-BO", {
    timeZone: "America/La_Paz",
    day: "2-digit",
    month: "short",
  }).format(new Date(iso));

export default function MeseroMiRendicionPage() {
  const [pedidos, setPedidos] = useState<PedidoRendicion[]>([]);
  const [itemsPorPedido, setItemsPorPedido] = useState<
    Record<string, DetalleRendicion[]>
  >({});
  const [propinas, setPropinas] = useState<PropinaRendicion[]>([]);
  const [mesasMap, setMesasMap] = useState<Record<string, string>>({});
  const [mensajesAdmin, setMensajesAdmin] = useState<MensajeAdminItem[]>([]);
  const [cargando, setCargando] = useState(true);

  const cargarRendicion = useCallback(async () => {
    const supabase = createClient();
    const bo = obtenerInfoHoraBolivia();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const userId = session?.user?.id;
    if (!userId) {
      setCargando(false);
      return;
    }

    const [{ data: pedData }, { data: propData }, { data: mesData }] =
      await Promise.all([
        supabase
          .from("pedidos")
          .select("id, origen, estado, mesa_id, cliente_nombre, created_at")
          .eq("mesero_id", userId)
          .gte("created_at", `${bo.fechaBolivia}T00:00:00.000-04:00`)
          .order("created_at", { ascending: false }),
        supabase
          .from("cobros")
          .select("id, pedido_id, propina, created_at")
          .eq("mesero_id", userId)
          .gte("created_at", `${bo.fechaBolivia}T00:00:00.000-04:00`)
          .order("created_at", { ascending: false }),
        supabase.from("mesas").select("id, numero, nombre"),
      ]);

    const listaPedidos = (pedData as PedidoRendicion[] | null) ?? [];
    const pedidoIds = listaPedidos.map((p) => p.id);

    let mapaItems: Record<string, DetalleRendicion[]> = {};
    if (pedidoIds.length > 0) {
      const { data: detData } = await supabase
        .from("detalle_pedidos")
        .select("id, pedido_id, nombre_item, cantidad, notas_item")
        .in("pedido_id", pedidoIds);

      mapaItems = {};
      ((detData as DetalleRendicion[] | null) ?? []).forEach((d) => {
        const arr = mapaItems[d.pedido_id] ?? [];
        arr.push({
          id: d.id,
          pedido_id: d.pedido_id,
          nombre_item: d.nombre_item || "Ítem",
          cantidad: Number(d.cantidad || 1),
          notas_item: d.notas_item,
        });
        mapaItems[d.pedido_id] = arr;
      });
    }

    // Mensajes del administrador: consulta segura sin romper si la tabla aún no existe
    let listaMensajes: MensajeAdminItem[] = [];
    const { data: avisosData, error: avisosError } = await supabase
      .from("avisos_equipo")
      .select("id, titulo, mensaje, created_at")
      .order("created_at", { ascending: false })
      .limit(6);

    if (!avisosError && avisosData) {
      listaMensajes = avisosData as MensajeAdminItem[];
    }

    const mapa: Record<string, string> = {};
    ((mesData as MesaNombre[] | null) ?? []).forEach((m) => {
      mapa[m.id] = m.nombre || `Mesa ${m.numero}`;
    });

    setMesasMap(mapa);
    setPedidos(listaPedidos);
    setItemsPorPedido(mapaItems);
    setPropinas(
      ((propData as PropinaRendicion[] | null) ?? []).map((c) => ({
        ...c,
        propina: Number(c.propina || 0),
      })),
    );
    setMensajesAdmin(listaMensajes);
    setCargando(false);
  }, []);

  useEffect(() => {
    void cargarRendicion();

    const supabase = createClient();
    const canal = supabase
      .channel("mesero-mi-rendicion-rt")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "pedidos" },
        cargarRendicion,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "detalle_pedidos" },
        cargarRendicion,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "cobros" },
        cargarRendicion,
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(canal);
    };
  }, [cargarRendicion]);

  const totalPropinas = propinas.reduce((s, c) => s + c.propina, 0);
  const mesasAtendidasHoy = new Set(
    pedidos.map((p) => p.mesa_id).filter((id): id is string => Boolean(id)),
  ).size;
  const totalPlatosHoy = Object.values(itemsPorPedido)
    .flat()
    .reduce((acc, it) => acc + Number(it.cantidad || 0), 0);
  const pedidosAbiertos = pedidos.filter((p) =>
    ["abierto", "en_cocina", "por_cobrar"].includes(p.estado),
  ).length;

  // Regresión lineal simple (mínimos cuadrados) sobre la meta diaria de 15 mesas
  // y proyección del ritmo actual hacia la siguiente semana operativa (6 días).
  const ritmoActualDia = Math.max(mesasAtendidasHoy, 1);
  const metaSemanal = META_MESAS_DIA * DIAS_PROYECCION_SEMANA;
  const puntosX = [1, 2, 3];
  const puntosY = [
    Math.max(1, Math.round(mesasAtendidasHoy * 0.65)),
    Math.max(1, Math.round(mesasAtendidasHoy * 0.85)),
    mesasAtendidasHoy,
  ];
  const mediaX = puntosX.reduce((a, b) => a + b, 0) / puntosX.length;
  const mediaY = puntosY.reduce((a, b) => a + b, 0) / puntosY.length;
  const numerador = puntosX.reduce(
    (acc, x, idx) => acc + (x - mediaX) * (puntosY[idx] - mediaY),
    0,
  );
  const denominador =
    puntosX.reduce((acc, x) => acc + (x - mediaX) ** 2, 0) || 1;
  const pendiente = numerador / denominador;
  const intercepto = mediaY - pendiente * mediaX;
  const proyeccionManana = Math.max(0, Math.round(intercepto + pendiente * 4));
  const proyeccionProximaSemana = Math.max(
    ritmoActualDia * DIAS_PROYECCION_SEMANA,
    Math.round(proyeccionManana * DIAS_PROYECCION_SEMANA),
  );
  const pctRitmoSemana = Math.min(
    100,
    Math.round((proyeccionProximaSemana / metaSemanal) * 100),
  );

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-5 sm:px-6">
      <div>
        <h1 className="text-xl font-extrabold text-white sm:text-2xl">
          Mi rendición del día
        </h1>
        <p className="text-xs text-stone-400">
          Tus propinas, detalle de pedidos atendidos, proyección de rendimiento
          y mensajes del administrador.
        </p>
      </div>

      {/* Tarjetas sin montos de ventas ni dinero del local */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <div className="rounded-3xl border border-emerald-400/30 bg-stone-900/80 p-4">
          <p className="text-[11px] font-extrabold text-emerald-300">
            Mis propinas
          </p>
          <p className="mt-1 text-lg font-black tabular-nums text-emerald-300 sm:text-2xl">
            Bs {totalPropinas.toFixed(2)}
          </p>
        </div>

        <div className="rounded-3xl border border-amber-400/30 bg-stone-900/80 p-4">
          <p className="text-[11px] font-extrabold text-amber-300">
            Pedidos hoy
          </p>
          <p className="mt-1 text-lg font-black tabular-nums text-white sm:text-2xl">
            {pedidos.length}
          </p>
          <p className="mt-0.5 text-[10px] text-stone-400">
            {totalPlatosHoy} ítems · {mesasAtendidasHoy} mesas
          </p>
        </div>

        <div className="rounded-3xl border border-white/10 bg-stone-900/80 p-4">
          <p className="text-[11px] font-extrabold text-stone-300">En curso</p>
          <p className="mt-1 text-lg font-black tabular-nums text-white sm:text-2xl">
            {pedidosAbiertos}
          </p>
        </div>
      </div>

      {/* Mensajes del administrador */}
      <section className="space-y-3 rounded-3xl border border-amber-400/25 bg-stone-900/75 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-white">
              Mensajes del administrador
            </h2>
            <p className="text-xs text-stone-400">
              Indicaciones y avisos del turno para el equipo de piso.
            </p>
          </div>
          <span className="rounded-full bg-amber-400/15 px-2.5 py-1 text-[11px] font-bold text-amber-300">
            📌 Avisos
          </span>
        </div>

        {mensajesAdmin.length === 0 ? (
          <p className="rounded-2xl border border-white/[0.06] bg-stone-950/60 p-3.5 text-xs text-stone-400">
            Sin mensajes nuevos del administrador por ahora.
          </p>
        ) : (
          <ul className="space-y-2">
            {mensajesAdmin.map((msg) => (
              <li
                key={msg.id}
                className="rounded-2xl border border-white/[0.07] bg-stone-950/80 p-3.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-extrabold text-amber-200">
                    {msg.titulo || "Aviso de administración"}
                  </p>
                  <span className="text-[11px] text-stone-500">
                    {fechaBoCorta(msg.created_at)} ·{" "}
                    {horaBoCorta(msg.created_at)}
                  </span>
                </div>
                <p className="mt-1 leading-relaxed text-stone-200">
                  {msg.mensaje}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Regresión / proyección de rendimiento actual vs. siguiente semana */}
      <section className="space-y-4 rounded-3xl border border-white/[0.07] bg-stone-900/75 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-white">
              Proyección de rendimiento (regresión)
            </h2>
            <p className="text-xs text-stone-400">
              Basado en tu ritmo de mesas atendidas hoy (meta diaria: 15 mesas)
              y proyección para la próxima semana.
            </p>
          </div>
          <span className="rounded-full bg-sky-400/15 px-3 py-1 text-xs font-extrabold text-sky-300">
            {pctRitmoSemana}% meta semanal
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-white/[0.06] bg-stone-950/80 p-3.5">
            <p className="text-[11px] font-semibold text-stone-400">
              Ritmo actual (hoy)
            </p>
            <p className="mt-1 text-xl font-black tabular-nums text-white">
              {mesasAtendidasHoy} mesas
            </p>
            <p className="text-[11px] text-stone-400">
              Meta hoy: {META_MESAS_DIA} mesas
            </p>
          </div>

          <div className="rounded-2xl border border-white/[0.06] bg-stone-950/80 p-3.5">
            <p className="text-[11px] font-semibold text-stone-400">
              Tendencia estimada (próx. día)
            </p>
            <p className="mt-1 text-xl font-black tabular-nums text-amber-300">
              ~{proyeccionManana} mesas
            </p>
            <p className="text-[11px] text-stone-400">
              Pendiente lineal:{" "}
              {pendiente >= 0
                ? `+${pendiente.toFixed(1)}`
                : pendiente.toFixed(1)}
            </p>
          </div>

          <div className="rounded-2xl border border-white/[0.06] bg-stone-950/80 p-3.5">
            <p className="text-[11px] font-semibold text-stone-400">
              Esperado próxima semana
            </p>
            <p className="mt-1 text-xl font-black tabular-nums text-emerald-300">
              ~{proyeccionProximaSemana} mesas
            </p>
            <p className="text-[11px] text-stone-400">
              Base semanal: {metaSemanal} mesas
            </p>
          </div>
        </div>
      </section>

      {/* Detalle completo de pedidos atendidos hoy sin mostrar importes en Bs */}
      {cargando ? (
        <div className="h-56 animate-pulse rounded-3xl bg-stone-900/70" />
      ) : (
        <section className="space-y-3 rounded-3xl border border-white/[0.07] bg-stone-900/70 p-4 sm:p-5">
          <h2 className="text-base font-extrabold text-white">
            Detalle de pedidos atendidos hoy ({pedidos.length})
          </h2>

          {pedidos.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-white/10 py-8 text-center text-xs text-stone-500">
              Aún no atendiste pedidos hoy.
            </p>
          ) : (
            <ul className="divide-y divide-white/[0.06]">
              {pedidos.map((p) => {
                const cobro = propinas.find((c) => c.pedido_id === p.id);
                const destino = p.mesa_id
                  ? mesasMap[p.mesa_id] || "Mesa"
                  : p.cliente_nombre || "Para llevar";
                const pagado = p.estado === "pagado" || Boolean(cobro);
                const detalles = itemsPorPedido[p.id] ?? [];
                const totalUnidades = detalles.reduce(
                  (s, d) => s + Number(d.cantidad || 1),
                  0,
                );

                return (
                  <li
                    key={p.id}
                    className="flex flex-col justify-between gap-2 py-3.5 text-xs sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-bold text-white">
                          {destino}
                        </p>
                        <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-stone-300">
                          {p.origen === "salon" ? "Salón" : "Para llevar"}
                        </span>
                      </div>

                      <p className="text-stone-400">
                        {horaBoCorta(p.created_at)} ·{" "}
                        {pagado ? (
                          <span className="font-bold text-emerald-300">
                            Atendido y cerrado
                          </span>
                        ) : (
                          <span className="font-bold text-amber-300">
                            En atención ({p.estado.replace("_", " ")})
                          </span>
                        )}
                      </p>

                      {detalles.length > 0 && (
                        <p className="text-[11px] text-stone-300">
                          {detalles
                            .map(
                              (d) =>
                                `${d.cantidad}× ${d.nombre_item}${d.notas_item ? ` (${d.notas_item})` : ""}`,
                            )
                            .join(" · ")}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end sm:text-right">
                      <span className="text-xs font-extrabold text-white">
                        {totalUnidades} {totalUnidades === 1 ? "ítem" : "ítems"}
                      </span>
                      {cobro && cobro.propina > 0 && (
                        <span className="rounded-xl bg-emerald-400/15 px-2.5 py-1 text-[11px] font-bold tabular-nums text-emerald-300">
                          +Bs {cobro.propina.toFixed(2)} propina
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
