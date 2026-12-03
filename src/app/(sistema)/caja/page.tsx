"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { PedidosParaLlevarCaja } from "@/components/caja/PedidosParaLlevarCaja";
import {
  ModalCobroMesa,
  type MesaCobroItem,
  type PedidoCobroItem,
  type PerfilCobrador,
} from "@/components/caja/ModalCobroMesa";

const QR_IMAGEN_SRC = "/qr-cobro.png";

const tarjetaClase =
  "rounded-3xl border border-white/[0.07] bg-gradient-to-b from-stone-900 to-stone-900/60 p-5 sm:p-6 shadow-lg shadow-black/20";

function VisorQrCobro({
  montoBs,
  compacto = false,
}: {
  montoBs: number;
  compacto?: boolean;
}) {
  const [sinImagen, setSinImagen] = useState(false);

  return (
    <div className="space-y-2 rounded-2xl border border-sky-400/35 bg-stone-950 p-3.5 text-center">
      <div className="flex items-center justify-between text-xs">
        <span className="font-bold text-sky-300">QR para escanear</span>
        <span className="font-black tabular-nums text-emerald-300">
          Bs {montoBs.toFixed(2)}
        </span>
      </div>

      <div
        className={`mx-auto flex items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-white p-2 ${
          compacto ? "h-40 w-40" : "h-52 w-52"
        }`}
      >
        {sinImagen ? (
          <p className="px-2 text-[11px] font-bold text-stone-800">
            Falta public/qr-cobro.png
          </p>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={QR_IMAGEN_SRC}
            alt={`Código QR por Bs ${montoBs.toFixed(2)}`}
            onError={() => setSinImagen(true)}
            className="h-full w-full object-contain"
          />
        )}
      </div>

      <p className="text-[11px] text-stone-400">
        Muestra este QR en pantalla y confirma cuando el pago figure abonado.
      </p>
    </div>
  );
}

export default function CajaPage() {
  const [mesas, setMesas] = useState<MesaCobroItem[]>([]);
  const [pedidos, setPedidos] = useState<PedidoCobroItem[]>([]);
  const [perfiles, setPerfiles] = useState<PerfilCobrador[]>([]);
  const [usuarioActualId, setUsuarioActualId] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

  const [zonaActiva, setZonaActiva] = useState<string>("Todas");
  const [mesaModalId, setMesaModalId] = useState<string | null>(null);

  const [mensaje, setMensaje] = useState<{
    tipo: "ok" | "error" | "alerta";
    texto: string;
  } | null>(null);

  useEffect(() => {
    if (!mensaje) return;
    const timer = setTimeout(() => {
      setMensaje(null);
    }, 3000);
    return () => clearTimeout(timer);
  }, [mensaje]);

  const cargarDatosCaja = useCallback(async () => {
    const supabase = createClient();

    const [
      {
        data: { user },
      },
      { data: mesasData },
      { data: pedidosData },
      { data: detallesData },
      { data: perfilesData },
    ] = await Promise.all([
      supabase.auth.getUser(),
      supabase
        .from("mesas")
        .select(
          "id, numero, nombre, zona, estado, habilitada, mesero_actual_id, unida_con_id",
        )
        .order("numero", { ascending: true }),
      supabase
        .from("pedidos")
        .select("id, origen, estado, mesa_id, mesero_id, cliente_nombre, total")
        .in("estado", ["abierto", "en_cocina", "por_cobrar"])
        .order("created_at", { ascending: true }),
      supabase
        .from("detalle_pedidos")
        .select("id, pedido_id, nombre_item, cantidad, subtotal, notas_item"),
      supabase.from("profiles").select("id, nombre, username, rol"),
    ]);

    const itemsPorPedido = new Map<string, PedidoCobroItem["items"]>();
    (detallesData ?? []).forEach((d) => {
      const lista = itemsPorPedido.get(d.pedido_id) ?? [];
      lista.push({
        id: d.id,
        pedido_id: d.pedido_id,
        nombre_item: d.nombre_item || "Ítem",
        cantidad: Number(d.cantidad || 1),
        subtotal: Number(d.subtotal || 0),
        notas_item: d.notas_item,
      });
      itemsPorPedido.set(d.pedido_id, lista);
    });

    const pedidosFormateados: PedidoCobroItem[] = (pedidosData ?? []).map(
      (p) => ({
        id: p.id,
        origen: p.origen,
        estado: p.estado,
        mesa_id: p.mesa_id,
        mesero_id: p.mesero_id,
        cliente_nombre: p.cliente_nombre,
        total: Number(p.total || 0),
        items: itemsPorPedido.get(p.id) ?? [],
      }),
    );

    setUsuarioActualId(user?.id ?? null);
    setMesas((mesasData ?? []) as MesaCobroItem[]);
    setPedidos(pedidosFormateados);
    setPerfiles((perfilesData ?? []) as PerfilCobrador[]);
    setCargando(false);
  }, []);

  useEffect(() => {
    void cargarDatosCaja();

    const supabase = createClient();
    const canal = supabase
      .channel(`caja-croquis-rt-${Date.now()}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "mesas" },
        () => void cargarDatosCaja(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "pedidos" },
        () => void cargarDatosCaja(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "detalle_pedidos" },
        () => void cargarDatosCaja(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "cobros" },
        () => void cargarDatosCaja(),
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(canal);
    };
  }, [cargarDatosCaja]);

  const mesasHabilitadas = mesas.filter((m) => m.habilitada);
  const zonasDisponibles = [
    "Todas",
    ...Array.from(new Set(mesasHabilitadas.map((m) => m.zona || "Salón"))),
  ];

  const mesasCroquis =
    zonaActiva === "Todas"
      ? mesasHabilitadas
      : mesasHabilitadas.filter((m) => m.zona === zonaActiva);

  const ocupadasCount = mesasHabilitadas.filter(
    (m) => m.estado === "ocupada",
  ).length;
  const suciasCount = mesasHabilitadas.filter(
    (m) => m.estado === "sucia",
  ).length;
  const disponiblesCount = mesasHabilitadas.filter(
    (m) => m.estado === "disponible",
  ).length;

  const mesaSeleccionada = mesas.find((m) => m.id === mesaModalId) ?? null;
  const mesaCabezaModal = mesaSeleccionada?.unida_con_id
    ? (mesas.find((m) => m.id === mesaSeleccionada.unida_con_id) ??
      mesaSeleccionada)
    : mesaSeleccionada;

  const pedidoModal: PedidoCobroItem | null = mesaCabezaModal
    ? (pedidos.find((p) => p.mesa_id === mesaCabezaModal.id) ?? null)
    : null;

  function obtenerNombrePerfil(perfilId?: string | null) {
    if (!perfilId) return "Sin asignar";
    return perfiles.find((m) => m.id === perfilId)?.nombre || "Personal";
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-3 gap-3">
        <div className={`${tarjetaClase} border-amber-400/30`}>
          <p className="text-xs font-extrabold text-amber-300">Ocupadas</p>
          <p className="mt-1 text-2xl font-black text-white">{ocupadasCount}</p>
        </div>
        <div className={`${tarjetaClase} border-rose-400/30`}>
          <p className="text-xs font-extrabold text-rose-300">
            Sucias (por limpiar)
          </p>
          <p className="mt-1 text-2xl font-black text-white">{suciasCount}</p>
        </div>
        <div className={`${tarjetaClase} border-emerald-400/30`}>
          <p className="text-xs font-extrabold text-emerald-300">Disponibles</p>
          <p className="mt-1 text-2xl font-black text-white">
            {disponiblesCount}
          </p>
        </div>
      </div>

      {mensaje && (
        <div
          className={`rounded-2xl border px-4 py-3 text-sm font-bold ${
            mensaje.tipo === "error"
              ? "border-rose-400/35 bg-rose-500/15 text-rose-200"
              : mensaje.tipo === "alerta"
                ? "border-amber-400/35 bg-amber-400/15 text-amber-200"
                : "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
          }`}
        >
          {mensaje.texto}
        </div>
      )}

      {cargando ? (
        <div className="h-72 animate-pulse rounded-3xl bg-stone-900/70" />
      ) : (
        <section className={`${tarjetaClase} space-y-4`}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-extrabold text-white">
                Croquis por sección
              </h2>
              <p className="text-xs text-stone-400">
                Toca una mesa para ver el detalle de consumo, recibo y cobro.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {zonasDisponibles.map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZonaActiva(z)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-extrabold transition ${
                    zonaActiva === z
                      ? "bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950"
                      : "border border-white/10 bg-stone-950 text-stone-300 hover:border-white/25"
                  }`}
                >
                  {z}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {mesasCroquis.map((mesa) => {
              const tieneUnidas = mesas.some(
                (m) => m.unida_con_id === mesa.id || mesa.unida_con_id === m.id,
              );
              const cabezaId = mesa.unida_con_id || mesa.id;
              const pedidoMesa = pedidos.find((p) => p.mesa_id === cabezaId);
              const meseroNombre = obtenerNombrePerfil(
                pedidoMesa?.mesero_id || mesa.mesero_actual_id,
              );

              const estiloEstado =
                mesa.estado === "ocupada"
                  ? "border-amber-400/50 bg-amber-400/10 hover:border-amber-300"
                  : mesa.estado === "sucia"
                    ? "border-rose-400/45 bg-rose-500/10 hover:border-rose-300"
                    : "border-emerald-400/35 bg-stone-950 hover:border-emerald-400";

              return (
                <button
                  key={mesa.id}
                  type="button"
                  onClick={() => setMesaModalId(mesa.id)}
                  className={`flex flex-col justify-between rounded-2xl border p-3.5 text-left transition ${estiloEstado}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-black text-white">
                        {mesa.nombre || `Mesa ${mesa.numero}`}
                      </p>
                      <p className="text-[11px] text-stone-400">{mesa.zona}</p>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                        mesa.estado === "ocupada"
                          ? "bg-amber-400/20 text-amber-300"
                          : mesa.estado === "sucia"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-emerald-500/20 text-emerald-300"
                      }`}
                    >
                      {mesa.estado}
                    </span>
                  </div>

                  <div className="mt-3 space-y-1 text-[11px]">
                    {tieneUnidas && (
                      <p className="font-extrabold text-purple-300">
                        🟣 Mesa unida
                      </p>
                    )}
                    {mesa.estado === "ocupada" && (
                      <>
                        <p className="truncate text-stone-300">
                          Atendió:{" "}
                          <span className="font-bold">{meseroNombre}</span>
                        </p>
                        {pedidoMesa && (
                          <p className="font-black tabular-nums text-emerald-300">
                            Bs {Number(pedidoMesa.total || 0).toFixed(2)}
                          </p>
                        )}
                      </>
                    )}
                    {mesa.estado === "sucia" && (
                      <p className="font-semibold text-rose-200/90">
                        Por limpiar
                      </p>
                    )}
                    {mesa.estado === "disponible" && (
                      <p className="text-stone-400">Disponible</p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <PedidosParaLlevarCaja />

      <ModalCobroMesa
        abierto={Boolean(mesaSeleccionada && pedidoModal && mesaCabezaModal)}
        onCerrar={() => setMesaModalId(null)}
        mesa={mesaSeleccionada}
        mesaCabeza={mesaCabezaModal}
        pedido={pedidoModal}
        perfiles={perfiles}
        usuarioActualId={usuarioActualId}
        onCobroExitoso={cargarDatosCaja}
        onNotificar={setMensaje}
      />
    </div>
  );
}
