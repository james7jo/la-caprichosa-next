"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  liberarMesaSinConsumo,
  separarMesas,
  unirMesas,
} from "@/actions/ventas-mesas.actions";
import type { MesaPlanoItem } from "@/components/mesas/plano-base";
import {
  ModalReservaComanda,
  type CategoriaReserva,
  type ProductoReserva,
} from "@/components/caja/ModalReservaComanda";

const CroquisSalonPrincipal = dynamic(
  () =>
    import("@/components/mesas/croquis-salon-principal").then(
      (m) => m.CroquisSalonPrincipal,
    ),
  { ssr: false },
);

const CroquisJardin = dynamic(
  () =>
    import("@/components/mesas/croquis-jardin").then((m) => m.CroquisJardin),
  { ssr: false },
);

const CroquisHamburgueseria = dynamic(
  () =>
    import("@/components/mesas/croquis-hamburgueseria").then(
      (m) => m.CroquisHamburgueseria,
    ),
  { ssr: false },
);

const CroquisGaraje = dynamic(
  () =>
    import("@/components/mesas/croquis-garaje").then((m) => m.CroquisGaraje),
  { ssr: false },
);

const SECCIONES = [
  "Salón Principal",
  "Jardín",
  "Hamburguesería",
  "Garaje",
] as const;

type ItemReservaResumen = {
  id: string;
  pedido_id: string;
  nombre_item: string;
  cantidad: number;
  subtotal: number;
  notas_item?: string | null;
};

type PedidoReservaActivo = {
  id: string;
  origen: string;
  estado: string;
  mesa_id?: string | null;
  mesero_id?: string | null;
  cliente_nombre?: string | null;
  notas?: string | null;
  total: number;
  created_at?: string;
  items: ItemReservaResumen[];
};

const nomMesa = (m: Pick<MesaPlanoItem, "nombre" | "numero">) =>
  m.nombre || `Mesa ${m.numero}`;

export default function CajaReservasPage() {
  const [userId, setUserId] = useState("");
  const [nombreOperador, setNombreOperador] = useState("Cajero / Mesero");
  const [nombresMeseros, setNombresMeseros] = useState<Record<string, string>>(
    {},
  );

  const [mesas, setMesas] = useState<MesaPlanoItem[]>([]);
  const [categorias, setCategorias] = useState<CategoriaReserva[]>([]);
  const [productos, setProductos] = useState<ProductoReserva[]>([]);
  const [pedidos, setPedidos] = useState<PedidoReservaActivo[]>([]);

  const [seccionActiva, setSeccionActiva] = useState<string>("Salón Principal");
  const [modoUnir, setModoUnir] = useState(false);
  const [mesaBaseUnirId, setMesaBaseUnirId] = useState<string | null>(null);
  const [uniendoMesa, setUniendoMesa] = useState(false);

  const [mesaReservaSeleccionada, setMesaReservaSeleccionada] =
    useState<MesaPlanoItem | null>(null);
  const [modalMenuReservaAbierto, setModalMenuReservaAbierto] = useState(false);
  const [mesaInicialModal, setMesaInicialModal] = useState<string | null>(null);
  const [unirInicialModal, setUnirInicialModal] = useState(false);

  const [mensaje, setMensaje] = useState<{
    tipo: "ok" | "error" | "alerta";
    texto: string;
  } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [isPendingEstado, startTransitionEstado] = useTransition();

  useEffect(() => {
    if (!mensaje) return;
    const t = setTimeout(() => setMensaje(null), 3500);
    return () => clearTimeout(t);
  }, [mensaje]);

  const cargar = useCallback(async () => {
    const supabase = createClient();

    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (session?.user) {
      setUserId(session.user.id);
    }

    const [
      { data: mData },
      { data: perfData },
      { data: cData },
      { data: pData },
      { data: pedData },
      { data: dData },
    ] = await Promise.all([
      supabase
        .from("mesas")
        .select(
          "id, numero, nombre, zona, capacidad, estado, habilitada, solo_fin_de_semana, unida_con_id, mesero_actual_id, pos_x, pos_y",
        )
        .order("numero", { ascending: true }),
      supabase.from("profiles").select("id, nombre, activo"),
      supabase
        .from("menu_categorias")
        .select("id, nombre, emoji")
        .order("orden", { ascending: true }),
      supabase
        .from("menu_items")
        .select("*")
        .order("nombre", { ascending: true }),
      supabase
        .from("pedidos")
        .select(
          "id, origen, estado, mesa_id, mesero_id, cliente_nombre, notas, total, created_at",
        )
        .in("estado", ["abierto", "en_cocina", "por_cobrar"])
        .order("created_at", { ascending: false }),
      supabase
        .from("detalle_pedidos")
        .select("id, pedido_id, nombre_item, cantidad, subtotal, notas_item"),
    ]);

    const mapaMeseros: Record<string, string> = {};
    (perfData ?? []).forEach((u) => {
      if (u.id) {
        mapaMeseros[u.id] = u.nombre || "Operador";
      }
    });

    if (session?.user?.id && mapaMeseros[session.user.id]) {
      setNombreOperador(mapaMeseros[session.user.id]);
    }

    const mapaItems = new Map<string, ItemReservaResumen[]>();
    (dData ?? []).forEach((d) => {
      const arr = mapaItems.get(d.pedido_id) ?? [];
      arr.push({
        id: d.id,
        pedido_id: d.pedido_id,
        nombre_item: d.nombre_item || "Ítem",
        cantidad: Number(d.cantidad || 1),
        subtotal: Number(d.subtotal || 0),
        notas_item: d.notas_item,
      });
      mapaItems.set(d.pedido_id, arr);
    });

    setNombresMeseros(mapaMeseros);
    setMesas((mData ?? []) as MesaPlanoItem[]);
    if (cData) setCategorias(cData as CategoriaReserva[]);
    if (pData) setProductos(pData as ProductoReserva[]);
    if (pedData) {
      setPedidos(
        (pedData as Omit<PedidoReservaActivo, "items">[]).map((p) => ({
          ...p,
          total: Number(p.total || 0),
          items: mapaItems.get(p.id) ?? [],
        })),
      );
    }
    setCargando(false);
  }, []);

  useEffect(() => {
    void cargar();
    const supabase = createClient();
    const canal = supabase
      .channel("caja-reservas-croquis-rt")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "mesas" },
        () => {
          void cargar();
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "pedidos" },
        () => {
          void cargar();
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "detalle_pedidos" },
        () => {
          void cargar();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(canal);
    };
  }, [cargar]);

  const mesasSeccion = mesas.filter((m) => m.zona === seccionActiva);
  const libresSeccion = mesasSeccion.filter(
    (m) => m.habilitada && m.estado === "disponible",
  ).length;
  const ocupadasSeccion = mesasSeccion.filter(
    (m) => m.habilitada && m.estado === "ocupada",
  ).length;
  const reservadasSeccion = mesasSeccion.filter(
    (m) => m.habilitada && m.estado === "reservada",
  ).length;
  const suciasSeccion = mesasSeccion.filter(
    (m) => m.habilitada && m.estado === "sucia",
  ).length;

  const mesaBaseUnir = mesas.find((m) => m.id === mesaBaseUnirId) ?? null;
  const tieneUnidasEnSeccion = mesasSeccion.some(
    (m) =>
      Boolean(m.unida_con_id) || mesas.some((h) => h.unida_con_id === m.id),
  );

  function cambiarEstadoReservaMesa(
    mesa: MesaPlanoItem,
    nuevoEstado: "ocupada" | "disponible",
  ) {
    startTransitionEstado(async () => {
      const supabase = createClient();
      const ahora = new Date().toISOString();
      const cabezaId = mesa.unida_con_id || mesa.id;
      const pedMesa = pedidos.find((p) => p.mesa_id === cabezaId);

      if (nuevoEstado === "ocupada") {
        const { error: updErr } = await supabase
          .from("mesas")
          .update({
            estado: "ocupada",
            mesero_actual_id: userId || mesa.mesero_actual_id || null,
            updated_at: ahora,
          })
          .eq("id", mesa.id);

        if (updErr) {
          setMensaje({ tipo: "error", texto: updErr.message });
          return;
        }

        await supabase
          .from("mesas")
          .update({
            estado: "ocupada",
            mesero_actual_id: userId || mesa.mesero_actual_id || null,
            updated_at: ahora,
          })
          .eq("unida_con_id", mesa.id);

        if (pedMesa) {
          await supabase
            .from("pedidos")
            .update({
              origen: "salon",
              mesero_id: userId || pedMesa.mesero_id || null,
              updated_at: ahora,
            })
            .eq("id", pedMesa.id);
        }

        setMesaReservaSeleccionada(null);
        setMensaje({
          tipo: "ok",
          texto: `${nomMesa(mesa)} pasó a Ocupada.`,
        });
        await cargar();
        return;
      }

      await supabase
        .from("mesas")
        .update({
          estado: "disponible",
          unida_con_id: null,
          mesero_actual_id: null,
          updated_at: ahora,
        })
        .eq("unida_con_id", mesa.id);

      const { error: libErr } = await supabase
        .from("mesas")
        .update({
          estado: "disponible",
          unida_con_id: null,
          mesero_actual_id: null,
          updated_at: ahora,
        })
        .eq("id", mesa.id);

      if (libErr) {
        setMensaje({ tipo: "error", texto: libErr.message });
        return;
      }

      if (pedMesa) {
        await supabase
          .from("pedidos")
          .update({
            mesa_id: null,
            notas:
              `[RESERVA LIBERADA · ${nomMesa(mesa)}] ${pedMesa.notas || ""}`.trim(),
            updated_at: ahora,
          })
          .eq("id", pedMesa.id);
      }

      setMesaReservaSeleccionada(null);
      setMensaje({
        tipo: "alerta",
        texto: `Reserva liberada: ${nomMesa(mesa)} quedó Libre.`,
      });
      await cargar();
    });
  }

  async function handleLiberarSinConsumo(mesaId: string) {
    const res = await liberarMesaSinConsumo(mesaId);
    if (res?.error) return;
    setMesaReservaSeleccionada(null);
    setMesaBaseUnirId(null);
    await cargar();
  }

  async function handleSepararGrupo() {
    const objetivoId =
      mesaBaseUnirId ||
      mesasSeccion.find((m) => mesas.some((h) => h.unida_con_id === m.id))
        ?.id ||
      mesasSeccion.find((m) => m.unida_con_id)?.unida_con_id ||
      null;

    if (!objetivoId) return;
    const res = await separarMesas(objetivoId);
    if (res?.error) return;
    setMesaBaseUnirId(null);
    await cargar();
  }

  async function handleTocarMesa(mesa: MesaPlanoItem) {
    if (!mesa.habilitada || uniendoMesa) return;
    setMensaje(null);

    if (modoUnir) {
      if (mesa.estado === "sucia" || mesa.estado === "ocupada") return;

      if (!mesaBaseUnirId) {
        setMesaBaseUnirId(mesa.id);
        return;
      }

      if (mesa.id === mesaBaseUnirId) {
        setMesaBaseUnirId(null);
        return;
      }

      setUniendoMesa(true);
      try {
        const res = await unirMesas(mesaBaseUnirId, mesa.id);
        if (!res?.error) {
          await cargar();
        }
      } finally {
        setUniendoMesa(false);
      }
      return;
    }

    if (mesa.estado === "reservada") {
      setMesaReservaSeleccionada(mesa);
      return;
    }

    if (mesa.estado === "disponible") {
      setMesaReservaSeleccionada(null);
      setMesaInicialModal(mesa.id);
      setUnirInicialModal(false);
      setModalMenuReservaAbierto(true);
    }
  }

  const propsCroquis = {
    mesas: mesasSeccion,
    userId,
    modoEditor: false,
    mesaSeleccionadaId: mesaBaseUnirId,
    onClickPlano: () => {},
    onClickMesa: handleTocarMesa,
  };

  const pedidoMesaReserva = mesaReservaSeleccionada
    ? (pedidos.find(
        (p) =>
          p.mesa_id ===
          (mesaReservaSeleccionada.unida_con_id || mesaReservaSeleccionada.id),
      ) ?? null)
    : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">
            Reservas en turno
          </h2>
          <p className="mt-0.5 text-xs text-stone-400 sm:text-sm">
            Toca una mesa en el croquis para abrir el menú y mandar comanda de
            reserva.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={() => {
              setModoUnir((v) => {
                const siguiente = !v;
                setMesaBaseUnirId(null);
                setMesaReservaSeleccionada(null);
                setUniendoMesa(false);
                return siguiente;
              });
            }}
            className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-extrabold transition ${
              modoUnir
                ? "border-amber-400 bg-amber-400 text-stone-950"
                : "border-amber-400/40 bg-amber-400/15 text-amber-300"
            }`}
          >
            {modoUnir ? "✕ Salir unir" : "🔗 Unir mesas"}
          </button>

          <button
            type="button"
            onClick={() => {
              setModoUnir(false);
              setMesaBaseUnirId(null);
              setMesaReservaSeleccionada(null);
              setMesaInicialModal(null);
              setUnirInicialModal(false);
              setModalMenuReservaAbierto(true);
            }}
            className="min-h-[42px] rounded-xl bg-gradient-to-r from-sky-400 to-cyan-500 px-3.5 py-2 text-xs font-black text-stone-950"
          >
            🛍️ Reserva para recoger
          </button>

          {tieneUnidasEnSeccion && (
            <button
              type="button"
              disabled={uniendoMesa}
              onClick={handleSepararGrupo}
              className="col-span-2 min-h-[40px] rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2 text-xs font-extrabold text-rose-200 sm:col-span-1"
            >
              ✂️ Separar mesas
            </button>
          )}
        </div>
      </div>

      {mensaje && (
        <div
          className={`rounded-2xl border px-4 py-2.5 text-xs font-extrabold ${
            mensaje.tipo === "error"
              ? "border-rose-400/35 bg-rose-500/15 text-rose-200"
              : mensaje.tipo === "alerta"
                ? "border-sky-400/35 bg-sky-400/15 text-sky-200"
                : "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
          }`}
        >
          {mensaje.texto}
        </div>
      )}

      {modoUnir && (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3.5 text-xs font-bold text-amber-200 sm:flex-row sm:items-center sm:justify-between">
          <span>
            {mesaBaseUnir
              ? `Base: ${nomMesa(mesaBaseUnir)}. Toca otra mesa para unirla.`
              : "Modo unir activo: toca la mesa principal y luego toca otra mesa para unirla."}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {mesaBaseUnir && (
              <button
                type="button"
                disabled={uniendoMesa}
                onClick={() => handleLiberarSinConsumo(mesaBaseUnir.id)}
                className="min-h-[38px] rounded-xl bg-emerald-400 px-3 py-1.5 text-xs font-black text-stone-950 hover:brightness-110"
              >
                🟢 Liberar mesa sin consumo
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setModoUnir(false);
                setMesaBaseUnirId(null);
                setUniendoMesa(false);
              }}
              className="min-h-[38px] rounded-xl border border-white/15 bg-stone-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-stone-800"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {mesaReservaSeleccionada &&
        mesaReservaSeleccionada.estado === "reservada" && (
          <div className="space-y-3 rounded-2xl border border-sky-400/45 bg-sky-950/35 p-3.5 text-xs text-sky-100 sm:p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-black text-white">
                  {nomMesa(mesaReservaSeleccionada)} · Estado: RESERVADA
                </p>
                <p className="text-stone-300">
                  Registró:{" "}
                  <span className="font-bold text-white">
                    {mesaReservaSeleccionada.mesero_actual_id
                      ? nombresMeseros[
                          mesaReservaSeleccionada.mesero_actual_id
                        ] || "Operador"
                      : "Sin asignar"}
                  </span>
                  {pedidoMesaReserva?.cliente_nombre
                    ? ` · Cliente: ${pedidoMesaReserva.cliente_nombre}`
                    : ""}
                </p>
                {pedidoMesaReserva?.notas && (
                  <p className="font-bold text-sky-300">
                    {pedidoMesaReserva.notas}
                  </p>
                )}
                {pedidoMesaReserva && pedidoMesaReserva.items.length > 0 && (
                  <div className="pt-1 text-stone-200">
                    {pedidoMesaReserva.items.map((it) => (
                      <span key={it.id} className="mr-3 inline-block">
                        {it.cantidad}× {it.nombre_item}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setMesaReservaSeleccionada(null)}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sky-200 hover:bg-white/10"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
              <button
                type="button"
                disabled={isPendingEstado}
                onClick={() =>
                  cambiarEstadoReservaMesa(mesaReservaSeleccionada, "ocupada")
                }
                className="min-h-[42px] rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-black text-stone-950 hover:brightness-110 disabled:opacity-50"
              >
                🍽️ Pasar a Ocupada (llegaron)
              </button>

              <button
                type="button"
                disabled={isPendingEstado}
                onClick={() =>
                  cambiarEstadoReservaMesa(
                    mesaReservaSeleccionada,
                    "disponible",
                  )
                }
                className="min-h-[42px] rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-extrabold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                🟢 Liberar reserva (volver a Libre)
              </button>
            </div>
          </div>
        )}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {SECCIONES.map((sec) => {
            const disp = mesas.filter(
              (m) =>
                m.zona === sec && m.habilitada && m.estado === "disponible",
            ).length;
            return (
              <button
                key={sec}
                type="button"
                onClick={() => {
                  setSeccionActiva(sec);
                  setMesaBaseUnirId(null);
                  setMesaReservaSeleccionada(null);
                }}
                className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-extrabold transition ${
                  seccionActiva === sec
                    ? "bg-amber-400 text-stone-950"
                    : "border border-white/10 bg-stone-900 text-stone-300 hover:border-white/25"
                }`}
              >
                {sec} ({disp} libres)
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs font-bold">
          <span className="text-emerald-300">🟢 Libres: {libresSeccion}</span>
          <span className="text-amber-300">🟡 Ocupadas: {ocupadasSeccion}</span>
          <span className="text-sky-300">
            🔵 Reservadas: {reservadasSeccion}
          </span>
          <span className="text-rose-300">🔴 Sucias: {suciasSeccion}</span>
        </div>
      </div>

      {cargando ? (
        <div className="h-[360px] animate-pulse rounded-3xl border border-white/10 bg-stone-900/60" />
      ) : (
        <div className="w-full overflow-x-auto rounded-3xl">
          {seccionActiva === "Jardín" ? (
            <CroquisJardin {...propsCroquis} />
          ) : seccionActiva === "Hamburguesería" ? (
            <CroquisHamburgueseria {...propsCroquis} />
          ) : seccionActiva === "Garaje" ? (
            <CroquisGaraje {...propsCroquis} />
          ) : (
            <CroquisSalonPrincipal {...propsCroquis} />
          )}
        </div>
      )}

      <ModalReservaComanda
        abierto={modalMenuReservaAbierto}
        mesaInicialId={mesaInicialModal}
        unirInicial={unirInicialModal}
        onCerrar={() => setModalMenuReservaAbierto(false)}
        mesas={mesas}
        categorias={categorias}
        productos={productos}
        usuarioId={userId}
        nombreOperador={nombreOperador}
        onGuardado={cargar}
        onNotificar={setMensaje}
      />
    </div>
  );
}
