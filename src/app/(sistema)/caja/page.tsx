"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { cobrarCuentaEnCaja } from "@/actions/caja.actions";
import { PedidosParaLlevarCaja } from "@/components/caja/PedidosParaLlevarCaja";
import {
  esEstacionImpresionLocalActiva,
  imprimirReciboEnEstacion,
} from "@/lib/print/comanda-cocina";

type MesaCaja = {
  id: string;
  numero: number;
  nombre?: string | null;
  zona: string;
  estado: string;
  habilitada: boolean;
  mesero_actual_id?: string | null;
  unida_con_id?: string | null;
};

type ItemPedidoCaja = {
  id: string;
  pedido_id: string;
  nombre_item: string;
  cantidad: number;
  subtotal: number;
  notas_item?: string | null;
};

type PedidoCaja = {
  id: string;
  origen: string;
  estado: string;
  mesa_id?: string | null;
  mesero_id?: string | null;
  cliente_nombre?: string | null;
  total: number;
  items: ItemPedidoCaja[];
};

type PerfilOperador = {
  id: string;
  nombre: string;
  username?: string | null;
};

type MetodoCobroCaja = "efectivo" | "qr" | "mixto";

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
  const router = useRouter();
  const [mesas, setMesas] = useState<MesaCaja[]>([]);
  const [pedidos, setPedidos] = useState<PedidoCaja[]>([]);
  const [perfiles, setPerfiles] = useState<PerfilOperador[]>([]);
  const [usuarioActualId, setUsuarioActualId] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

  const [zonaActiva, setZonaActiva] = useState<string>("Todas");
  const [mesaModalId, setMesaModalId] = useState<string | null>(null);
  const [metodoPago, setMetodoPago] = useState<MetodoCobroCaja>("efectivo");
  const [propinaInput, setPropinaInput] = useState("");
  const [montoPagadoInput, setMontoPagadoInput] = useState("");
  const [mixtoEfectivoInput, setMixtoEfectivoInput] = useState("");
  const [mixtoQrInput, setMixtoQrInput] = useState("");
  const [notaCobroInput, setNotaCobroInput] = useState("");

  // Credencial del cobrador + relevo solo cuando cambia respecto a quien atendió
  const [cobradorIdInput, setCobradorIdInput] = useState<string>("");
  const [passwordCobradorInput, setPasswordCobradorInput] = useState("");
  const [asumeRelevo, setAsumeRelevo] = useState(false);
  const [motivoRelevoInput, setMotivoRelevoInput] = useState("");

  const [mensaje, setMensaje] = useState<{
    tipo: "ok" | "error" | "alerta";
    texto: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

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
      supabase
        .from("profiles")
        .select("id, nombre, username")
        .neq("activo", false)
        .order("nombre", { ascending: true }),
    ]);

    const itemsPorPedido = new Map<string, ItemPedidoCaja[]>();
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

    const pedidosFormateados: PedidoCaja[] = (pedidosData ?? []).map((p) => ({
      id: p.id,
      origen: p.origen,
      estado: p.estado,
      mesa_id: p.mesa_id,
      mesero_id: p.mesero_id,
      cliente_nombre: p.cliente_nombre,
      total: Number(p.total || 0),
      items: itemsPorPedido.get(p.id) ?? [],
    }));

    setUsuarioActualId(user?.id ?? null);
    setMesas((mesasData ?? []) as MesaCaja[]);
    setPedidos(pedidosFormateados);
    setPerfiles((perfilesData ?? []) as PerfilOperador[]);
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

  const mesasUnidasModal = mesaCabezaModal
    ? mesas.filter((m) => m.unida_con_id === mesaCabezaModal.id)
    : [];

  const etiquetaMesaModal = mesaCabezaModal
    ? [mesaCabezaModal, ...mesasUnidasModal]
        .map((m) => m.nombre || `Mesa ${m.numero}`)
        .join(" + ")
    : "";

  const pedidoModal: PedidoCaja | null = mesaCabezaModal
    ? (pedidos.find((p) => p.mesa_id === mesaCabezaModal.id) ?? null)
    : null;

  const subtotalCuentaModal = Number(pedidoModal?.total || 0);
  const propinaModalNum = Math.max(0, Number(propinaInput) || 0);
  const totalConPropinaModal = subtotalCuentaModal + propinaModalNum;
  const montoPagadoNum = Math.max(0, Number(montoPagadoInput) || 0);
  const diferenciaCambioModal =
    metodoPago === "efectivo" && montoPagadoInput.trim() !== ""
      ? montoPagadoNum - totalConPropinaModal
      : 0;

  const mixtoEfectivoNum = Math.max(0, Number(mixtoEfectivoInput) || 0);
  const mixtoQrNum = Math.max(0, Number(mixtoQrInput) || 0);
  const sumaMixtaNum = Number((mixtoEfectivoNum + mixtoQrNum).toFixed(2));
  const diferenciaMixtoModal = Number(
    (totalConPropinaModal - sumaMixtaNum).toFixed(2),
  );

  const meseroOriginalIdModal =
    pedidoModal?.mesero_id || mesaCabezaModal?.mesero_actual_id || null;
  const cobradorEfectivoId = cobradorIdInput || usuarioActualId || "";

  const esMismoUsuarioQueAtendio = Boolean(
    usuarioActualId &&
      cobradorEfectivoId === usuarioActualId &&
      (!meseroOriginalIdModal ||
        String(meseroOriginalIdModal) === String(usuarioActualId)),
  );
  const requierePassword = !esMismoUsuarioQueAtendio;

  const esRelevoModal = Boolean(
    meseroOriginalIdModal &&
      cobradorEfectivoId &&
      String(meseroOriginalIdModal) !== String(cobradorEfectivoId),
  );

  function obtenerNombrePerfil(perfilId?: string | null) {
    if (!perfilId) return "Sin asignar";
    return perfiles.find((m) => m.id === perfilId)?.nombre || "Personal";
  }

  function abrirModalMesa(mesa: MesaCaja) {
    const cabezaId = mesa.unida_con_id || mesa.id;
    const ped = pedidos.find((p) => p.mesa_id === cabezaId);
    const totalBase = Number(ped?.total || 0);
    setMetodoPago("efectivo");
    setPropinaInput("");
    setMontoPagadoInput(totalBase > 0 ? totalBase.toFixed(2) : "");
    setMixtoEfectivoInput("");
    setMixtoQrInput("");
    setNotaCobroInput("");
    setCobradorIdInput(usuarioActualId ?? "");
    setPasswordCobradorInput("");
    setAsumeRelevo(false);
    setMotivoRelevoInput("");
    setMesaModalId(mesa.id);
  }

  function autocompletarQrMixto() {
    const restante = Math.max(
      0,
      Number((totalConPropinaModal - mixtoEfectivoNum).toFixed(2)),
    );
    setMixtoQrInput(restante > 0 ? restante.toFixed(2) : "");
  }

  function dispararReciboEnEstacion(datosRecibo: {
    pedidoId: string;
    mesaId: string | null;
    mesa: string;
    mesero: string;
    cobradoPor: string;
    metodo: MetodoCobroCaja;
    subtotal: number;
    propina: number;
    total: number;
    montoPagado: number | null;
    cambio: number | null;
    nota: string | null;
    items: {
      nombre: string;
      cantidad: number;
      subtotal: number;
      notas?: string | null;
    }[];
    forzarSinAutoImprimir: boolean;
  }) {
    void imprimirReciboEnEstacion({
      pedidoId: datosRecibo.pedidoId,
      mesaId: datosRecibo.mesaId,
      destino: datosRecibo.mesa,
      entregaA: `Entregar / Cobrar: ${datosRecibo.mesa}`,
      mesero: datosRecibo.mesero,
      cobradoPor: datosRecibo.cobradoPor,
      metodo: datosRecibo.metodo,
      subtotal: datosRecibo.subtotal,
      propina: datosRecibo.propina,
      total: datosRecibo.total,
      montoPagado: datosRecibo.montoPagado,
      cambio: datosRecibo.cambio,
      nota: datosRecibo.nota,
      items: datosRecibo.items,
      soloRemoto: datosRecibo.forzarSinAutoImprimir,
    }).catch(() => null);
  }

  function handleConfirmarPago(e: React.FormEvent) {
    e.preventDefault();
    if (!pedidoModal || !mesaCabezaModal) return;
    setMensaje(null);

    if (requierePassword && !passwordCobradorInput.trim()) {
      setMensaje({
        tipo: "error",
        texto:
          "Ingresa la contraseña del cobrador porque no coincide con tu sesión en esta mesa.",
      });
      return;
    }

    if (esRelevoModal && !asumeRelevo) {
      setMensaje({
        tipo: "error",
        texto: `Esta mesa pertenece a ${obtenerNombrePerfil(meseroOriginalIdModal)}. Marca la casilla asumiendo la responsabilidad del relevo.`,
      });
      return;
    }

    if (
      metodoPago === "efectivo" &&
      montoPagadoInput.trim() !== "" &&
      montoPagadoNum < totalConPropinaModal
    ) {
      setMensaje({
        tipo: "error",
        texto: `El monto entregado (Bs ${montoPagadoNum.toFixed(2)}) es menor al total con propina (Bs ${totalConPropinaModal.toFixed(2)}).`,
      });
      return;
    }

    if (metodoPago === "mixto") {
      if (sumaMixtaNum <= 0 || Math.abs(diferenciaMixtoModal) > 0.009) {
        setMensaje({
          tipo: "error",
          texto: `El pago mixto (Efectivo + QR) debe sumar Bs ${totalConPropinaModal.toFixed(2)}. Llevas Bs ${sumaMixtaNum.toFixed(2)}.`,
        });
        return;
      }
    }

    const pedidoIdActual = pedidoModal.id;
    const cabezaIdActual = mesaCabezaModal.id;
    const meseroIdActual =
      pedidoModal.mesero_id || mesaCabezaModal.mesero_actual_id || null;
    const nombreCobrado = etiquetaMesaModal;
    const metodoActual = metodoPago;
    const propinaActual = propinaModalNum;
    const efActual = mixtoEfectivoNum;
    const qrActual = mixtoQrNum;
    const passActual = requierePassword ? passwordCobradorInput : "";
    const cobradorIdSeleccionado = cobradorEfectivoId || usuarioActualId || "";
    const perfilCobrador = perfiles.find((p) => p.id === cobradorIdSeleccionado);
    const nombreCobradorReal =
      perfilCobrador?.nombre || obtenerNombrePerfil(cobradorIdSeleccionado);
    const nombreMeseroAtendio = obtenerNombrePerfil(meseroIdActual);
    const usernameCobradorActual = perfilCobrador?.username ?? null;
    const asumeRelevoActual = esRelevoModal ? asumeRelevo : false;
    const motivoRelevoActual = esRelevoModal
      ? motivoRelevoInput.trim() || null
      : null;

    const idsMesasAfectadas = [
      cabezaIdActual,
      ...mesas
        .filter((m) => m.unida_con_id === cabezaIdActual)
        .map((m) => m.id),
    ];

    const notaFinal = [
      metodoActual === "mixto"
        ? `Mixto: Efectivo Bs ${efActual.toFixed(2)} + QR Bs ${qrActual.toFixed(2)}`
        : null,
      notaCobroInput.trim() || null,
      esRelevoModal
        ? `[RELEVO] Atendió: ${nombreMeseroAtendio} · Cobró: ${nombreCobradorReal}${
            motivoRelevoActual ? ` · Motivo: ${motivoRelevoActual}` : ""
          }`
        : null,
    ]
      .filter(Boolean)
      .join(" · ");

    const forzarSinAutoImprimir =
      esRelevoModal || !esEstacionImpresionLocalActiva();

    dispararReciboEnEstacion({
      pedidoId: pedidoIdActual,
      mesaId: cabezaIdActual,
      mesa: nombreCobrado,
      mesero: nombreMeseroAtendio,
      cobradoPor: nombreCobradorReal,
      metodo: metodoActual,
      subtotal: subtotalCuentaModal,
      propina: propinaActual,
      total: totalConPropinaModal,
      montoPagado:
        metodoActual === "efectivo" && montoPagadoInput.trim() !== ""
          ? montoPagadoNum
          : metodoActual === "mixto"
            ? sumaMixtaNum
            : null,
      cambio:
        metodoActual === "efectivo" &&
        montoPagadoInput.trim() !== "" &&
        diferenciaCambioModal >= 0
          ? diferenciaCambioModal
          : null,
      nota: notaFinal || null,
      items: pedidoModal.items.map((it) => ({
        nombre: it.nombre_item,
        cantidad: it.cantidad,
        subtotal: Number(it.subtotal || 0),
        notas: it.notas_item,
      })),
      forzarSinAutoImprimir,
    });

    setMesas((prev) =>
      prev.map((m) =>
        m.id === cabezaIdActual || m.unida_con_id === cabezaIdActual
          ? { ...m, estado: "sucia", unida_con_id: null }
          : m,
      ),
    );
    setPedidos((prev) => prev.filter((p) => p.id !== pedidoIdActual));
    setMesaModalId(null);
    setPropinaInput("");
    setMontoPagadoInput("");
    setMixtoEfectivoInput("");
    setMixtoQrInput("");
    setNotaCobroInput("");
    setPasswordCobradorInput("");
    setAsumeRelevo(false);
    setMotivoRelevoInput("");
    setMensaje({
      tipo: "ok",
      texto: `Cobro aplicado (${metodoActual.toUpperCase()}) en ${nombreCobrado} · Recibo enviado a impresión.`,
    });

    startTransition(async () => {
      if (metodoActual === "mixto") {
        const checkAuth = await cobrarCuentaEnCaja({
          pedidoId: pedidoIdActual,
          metodo: "efectivo",
          propina: 0,
          password: passActual,
          cobradorId: cobradorIdSeleccionado || undefined,
          usernameCobrador: usernameCobradorActual,
          asumeResponsabilidadRelevo: asumeRelevoActual,
          motivoRelevo: motivoRelevoActual,
        });

        if (checkAuth?.error) {
          setMensaje({ tipo: "error", texto: checkAuth.error });
          await cargarDatosCaja();
          return;
        }

        const supabase = createClient();
        const cobradorRealId = cobradorIdSeleccionado || usuarioActualId;

        if (efActual > 0 && qrActual > 0) {
          await supabase
            .from("cobros")
            .delete()
            .eq("pedido_id", pedidoIdActual);
          const { error: mixErr } = await supabase.from("cobros").insert([
            {
              pedido_id: pedidoIdActual,
              mesero_id: meseroIdActual,
              registrado_por: cobradorRealId,
              metodo: "efectivo",
              monto: efActual,
              propina: propinaActual,
              validado_en_caja: true,
              validado_por: cobradorRealId,
              validado_en: new Date().toISOString(),
            },
            {
              pedido_id: pedidoIdActual,
              mesero_id: meseroIdActual,
              registrado_por: cobradorRealId,
              metodo: "qr",
              monto: qrActual,
              propina: 0,
              validado_en_caja: true,
              validado_por: cobradorRealId,
              validado_en: new Date().toISOString(),
            },
          ]);

          if (mixErr) {
            setMensaje({ tipo: "error", texto: mixErr.message });
            await cargarDatosCaja();
            return;
          }
        }

        if (notaFinal) {
          await supabase
            .from("pedidos")
            .update({ notas: notaFinal })
            .eq("id", pedidoIdActual);
        }

        if (idsMesasAfectadas.length > 0) {
          await supabase
            .from("mesas")
            .update({
              estado: "sucia",
              unida_con_id: null,
              mesero_actual_id: null,
            })
            .in("id", idsMesasAfectadas);
        }

        await cargarDatosCaja();
        router.refresh();
        return;
      }

      const res = await cobrarCuentaEnCaja({
        pedidoId: pedidoIdActual,
        metodo: metodoActual,
        propina: propinaActual,
        password: passActual,
        cobradorId: cobradorIdSeleccionado || undefined,
        usernameCobrador: usernameCobradorActual,
        asumeResponsabilidadRelevo: asumeRelevoActual,
        motivoRelevo: motivoRelevoActual,
      });

      if (res?.error) {
        setMensaje({ tipo: "error", texto: res.error });
        await cargarDatosCaja();
        return;
      }

      if (notaFinal) {
        const supabase = createClient();
        await supabase
          .from("pedidos")
          .update({ notas: notaFinal })
          .eq("id", pedidoIdActual);
      }

      await cargarDatosCaja();
      router.refresh();
    });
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
                  onClick={() => abrirModalMesa(mesa)}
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

      {mesaSeleccionada && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-3xl border border-white/10 bg-stone-900 p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.07] pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-black text-white">
                    {etiquetaMesaModal}
                  </h3>
                  {mesasUnidasModal.length > 0 && (
                    <span className="rounded-full border border-purple-400/40 bg-purple-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-purple-200">
                      Mesas unidas
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-stone-400">
                  Estado:{" "}
                  <span className="font-bold uppercase text-stone-200">
                    {mesaSeleccionada.estado}
                  </span>{" "}
                  · Atendió:{" "}
                  <span className="font-bold text-amber-300">
                    {obtenerNombrePerfil(meseroOriginalIdModal)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMesaModalId(null)}
                className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 text-sm font-bold text-white hover:bg-white/15"
              >
                ✕
              </button>
            </div>

            {!pedidoModal || pedidoModal.items.length === 0 ? (
              <div className="space-y-4 py-6 text-center">
                <p className="text-sm text-stone-300">
                  Esta mesa no tiene consumos abiertos por cobrar.
                </p>
                <button
                  type="button"
                  onClick={() => setMesaModalId(null)}
                  className="rounded-2xl border border-white/10 bg-white/5 px-5 py-2.5 text-xs font-extrabold text-white"
                >
                  Cerrar
                </button>
              </div>
            ) : (
              <form onSubmit={handleConfirmarPago} className="mt-4 space-y-4">
                <div className="space-y-2 rounded-2xl border border-white/[0.07] bg-stone-950 p-4">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-stone-400">
                    Detalle de consumo
                  </p>
                  <ul className="divide-y divide-white/[0.06] text-sm">
                    {pedidoModal.items.map((it) => (
                      <li
                        key={it.id}
                        className="flex items-start justify-between gap-2 py-2"
                      >
                        <div>
                          <p className="font-bold text-white">
                            {it.cantidad}× {it.nombre_item}
                          </p>
                          {it.notas_item && (
                            <p className="text-xs text-amber-300/85">
                              {it.notas_item}
                            </p>
                          )}
                        </div>
                        <span className="font-bold tabular-nums text-stone-200">
                          Bs {Number(it.subtotal).toFixed(2)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="space-y-1 border-t border-white/[0.07] pt-3 text-xs">
                    <div className="flex items-center justify-between text-stone-400">
                      <span>Consumo</span>
                      <span className="font-bold tabular-nums text-stone-200">
                        Bs {subtotalCuentaModal.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-stone-400">
                      <span>Propina</span>
                      <span className="font-bold tabular-nums text-amber-300">
                        Bs {propinaModalNum.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-sm font-extrabold text-white">
                        Total a pagar
                      </span>
                      <span className="text-xl font-black tabular-nums text-emerald-300">
                        Bs {totalConPropinaModal.toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-stone-300">
                    Método de pago
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(["efectivo", "qr", "mixto"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMetodoPago(m)}
                        className={`rounded-2xl border py-3 text-xs font-black uppercase transition ${
                          metodoPago === m
                            ? "border-amber-400 bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950"
                            : "border-white/10 bg-stone-950 text-stone-300 hover:border-white/25"
                        }`}
                      >
                        {m === "efectivo"
                          ? "💵 Efectivo"
                          : m === "qr"
                            ? "📱 QR"
                            : "🔀 Mixto"}
                      </button>
                    ))}
                  </div>
                </div>

                {metodoPago === "qr" && (
                  <VisorQrCobro montoBs={totalConPropinaModal} />
                )}

                {metodoPago === "mixto" ? (
                  <div className="space-y-2.5 rounded-2xl border border-amber-400/25 bg-stone-950 p-3.5">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label className="block text-xs font-bold text-stone-300">
                          Efectivo (Bs)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={mixtoEfectivoInput}
                          onChange={(e) =>
                            setMixtoEfectivoInput(e.target.value)
                          }
                          placeholder="0.00"
                          className="w-full rounded-xl border border-white/10 bg-stone-900 px-3.5 py-2.5 text-sm text-white"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="block text-xs font-bold text-stone-300">
                            QR (Bs)
                          </label>
                          <button
                            type="button"
                            onClick={autocompletarQrMixto}
                            className="text-[11px] font-extrabold text-amber-300 hover:underline"
                          >
                            Completar resto
                          </button>
                        </div>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={mixtoQrInput}
                          onChange={(e) => setMixtoQrInput(e.target.value)}
                          placeholder="0.00"
                          className="w-full rounded-xl border border-white/10 bg-stone-900 px-3.5 py-2.5 text-sm text-white"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-stone-300">
                        Propina (Bs)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={propinaInput}
                        onChange={(e) => setPropinaInput(e.target.value)}
                        placeholder="0.00"
                        className="w-full rounded-xl border border-white/10 bg-stone-900 px-3.5 py-2.5 text-sm text-white"
                      />
                    </div>

                    <div className="flex items-center justify-between border-t border-white/[0.07] pt-2 text-xs">
                      <span className="text-stone-400">
                        Suma mixta: Bs {sumaMixtaNum.toFixed(2)}
                      </span>
                      <span
                        className={`font-extrabold ${
                          Math.abs(diferenciaMixtoModal) < 0.009 &&
                          sumaMixtaNum > 0
                            ? "text-emerald-300"
                            : "text-amber-300"
                        }`}
                      >
                        {Math.abs(diferenciaMixtoModal) < 0.009 &&
                        sumaMixtaNum > 0
                          ? "Cuadrado ✅"
                          : diferenciaMixtoModal > 0
                            ? `Falta Bs ${diferenciaMixtoModal.toFixed(2)}`
                            : `Excede Bs ${Math.abs(diferenciaMixtoModal).toFixed(2)}`}
                      </span>
                    </div>

                    {mixtoQrNum > 0 && (
                      <VisorQrCobro montoBs={mixtoQrNum} compacto />
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-stone-300">
                        Propina (Bs)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={propinaInput}
                        onChange={(e) => setPropinaInput(e.target.value)}
                        placeholder="0.00"
                        className="w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-sm text-white"
                      />
                    </div>

                    {metodoPago === "efectivo" && (
                      <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-stone-300">
                          Cliente paga con (Bs)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={montoPagadoInput}
                          onChange={(e) => setMontoPagadoInput(e.target.value)}
                          placeholder={totalConPropinaModal.toFixed(2)}
                          className="w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-sm text-white"
                        />
                      </div>
                    )}
                  </div>
                )}

                {metodoPago === "efectivo" &&
                  montoPagadoInput.trim() !== "" && (
                    <div className="flex items-center justify-between rounded-2xl border border-white/[0.07] bg-stone-950 px-4 py-2.5 text-xs">
                      <span className="font-bold text-stone-300">
                        Cambio a devolver
                      </span>
                      <span
                        className={`text-base font-black tabular-nums ${
                          diferenciaCambioModal < 0
                            ? "text-rose-400"
                            : "text-emerald-300"
                        }`}
                      >
                        {diferenciaCambioModal < 0
                          ? `Falta Bs ${Math.abs(diferenciaCambioModal).toFixed(2)}`
                          : `Bs ${diferenciaCambioModal.toFixed(2)}`}
                      </span>
                    </div>
                  )}

                <div className="space-y-2.5 rounded-2xl border border-amber-400/30 bg-stone-950/90 p-3.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                      Credencial de quien cobra
                    </p>
                    {esMismoUsuarioQueAtendio && (
                      <span className="rounded-full bg-emerald-400/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                        Misma sesión · Sin clave
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-stone-300">
                        Usuario que cobra
                      </label>
                      <select
                        value={cobradorEfectivoId}
                        onChange={(e) => {
                          setCobradorIdInput(e.target.value);
                          setPasswordCobradorInput("");
                          setAsumeRelevo(false);
                        }}
                        className="w-full rounded-xl border border-white/10 bg-stone-900 px-3 py-2 text-xs font-bold text-white"
                      >
                        {perfiles.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nombre}
                          </option>
                        ))}
                      </select>
                    </div>

                    {requierePassword && (
                      <div className="space-y-1">
                        <label className="block text-[11px] font-bold text-stone-300">
                          Contraseña de quien cobra *
                        </label>
                        <input
                          type="password"
                          required
                          value={passwordCobradorInput}
                          onChange={(e) =>
                            setPasswordCobradorInput(e.target.value)
                          }
                          placeholder="Ingresa contraseña"
                          className="w-full rounded-xl border border-amber-400/40 bg-stone-900 px-3 py-2 text-xs text-white"
                        />
                      </div>
                    )}
                  </div>

                  {esRelevoModal && (
                    <div className="space-y-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3">
                      <p className="text-xs font-extrabold text-rose-200">
                        ⚠️ Relevo: esta mesa fue atendida por{" "}
                        {obtenerNombrePerfil(meseroOriginalIdModal)} y la
                        cobrará {obtenerNombrePerfil(cobradorEfectivoId)}.
                      </p>
                      <label className="flex cursor-pointer items-start gap-2 text-xs font-bold text-white">
                        <input
                          type="checkbox"
                          checked={asumeRelevo}
                          onChange={(e) => setAsumeRelevo(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-white/20"
                        />
                        <span>
                          Confirmo que asumo la responsabilidad de este cobro
                          por relevo de{" "}
                          {obtenerNombrePerfil(meseroOriginalIdModal)}.
                        </span>
                      </label>
                      <input
                        type="text"
                        value={motivoRelevoInput}
                        onChange={(e) => setMotivoRelevoInput(e.target.value)}
                        placeholder="Motivo del relevo (opcional)"
                        className="w-full rounded-xl border border-white/10 bg-stone-950 px-3 py-2 text-xs text-white"
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-stone-300">
                    Nota de caja (opcional)
                  </label>
                  <input
                    type="text"
                    value={notaCobroInput}
                    onChange={(e) => setNotaCobroInput(e.target.value)}
                    placeholder="Ej. cliente frecuente, vuelve luego"
                    className="w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-sm text-white"
                  />
                </div>

                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={isPending}
                    className="w-full rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 py-3.5 text-sm font-black text-stone-950 shadow-lg shadow-orange-600/25 transition hover:brightness-110 disabled:opacity-50"
                  >
                    {isPending
                      ? "Aplicando cobro..."
                      : esRelevoModal
                        ? "🧾 Confirmar cobro por relevo e imprimir"
                        : "🧾 Confirmar pago e imprimir recibo"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}