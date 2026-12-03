"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  cobrarCuentaEnCaja,
  type PartePagoMixtoInput,
} from "@/actions/caja.actions";
import {
  ModalMenuComanda,
  type CategoriaComanda,
  type MesaComandaActiva,
  type MeseroOpcion,
  type PedidoComanda,
  type ProductoComanda,
} from "@/components/mesas/ModalMenuComanda";

type MetodoCobroLlevar = "efectivo" | "qr" | "mixto";

const QR_IMAGEN_SRC = "/qr-cobro.png";

function esHoyBolivia(iso?: string | null): boolean {
  if (!iso) return true;
  const hoy = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/La_Paz",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const dia = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/La_Paz",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));

  return hoy === dia;
}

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

export default function CajaLlevarPage() {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [categorias, setCategorias] = useState<CategoriaComanda[]>([]);
  const [productos, setProductos] = useState<ProductoComanda[]>([]);
  const [pedidos, setPedidos] = useState<PedidoComanda[]>([]);
  const [mesas, setMesas] = useState<MesaComandaActiva[]>([]);
  const [meseros, setMeseros] = useState<MeseroOpcion[]>([]);
  const [usuarioActualId, setUsuarioActualId] = useState<string>("");
  const [marcandoId, setMarcandoId] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{
    tipo: "ok" | "error" | "alerta";
    texto: string;
  } | null>(null);

  // Estado del modal de cobro directo para llevar
  const [pedidoCobrar, setPedidoCobrar] = useState<PedidoComanda | null>(null);
  const [metodoPago, setMetodoPago] = useState<MetodoCobroLlevar>("efectivo");
  const [propinaInput, setPropinaInput] = useState("");
  const [montoPagadoInput, setMontoPagadoInput] = useState("");
  const [mixtoEfectivoInput, setMixtoEfectivoInput] = useState("");
  const [mixtoQrInput, setMixtoQrInput] = useState("");
  const [asumeRelevoCobro, setAsumeRelevoCobro] = useState(false);
  const [isPendingCobro, startTransitionCobro] = useTransition();

  const cargarTodo = useCallback(async () => {
    const supabase = createClient();
    const [
      {
        data: { user },
      },
      { data: cats },
      { data: prods },
      { data: peds },
      { data: dets },
      { data: ms },
      { data: profs },
    ] = await Promise.all([
      supabase.auth.getUser(),
      supabase
        .from("menu_categorias")
        .select("id, nombre, emoji, label")
        .order("orden", { ascending: true }),
      supabase
        .from("menu_items")
        .select(
          "id, nombre, categoria, precio_base, imagen_url, personalizacion, stock_actual, controlar_stock, activo",
        )
        .order("nombre", { ascending: true }),
      supabase
        .from("pedidos")
        .select(
          "id, origen, estado, mesa_id, mesero_id, cliente_nombre, notas, total, created_at",
        )
        .neq("estado", "cancelado")
        .order("created_at", { ascending: false }),
      supabase
        .from("detalle_pedidos")
        .select(
          "id, pedido_id, nombre_item, cantidad, subtotal, notas_item, created_at",
        ),
      supabase
        .from("mesas")
        .select(
          "id, numero, nombre, zona, estado, habilitada, mesero_actual_id, unida_con_id, capacidad",
        )
        .order("numero", { ascending: true }),
      supabase.from("profiles").select("id, nombre"),
    ]);

    if (user?.id) {
      setUsuarioActualId(user.id);
    }

    const porPedido = new Map<string, PedidoComanda["items"]>();
    for (const d of dets ?? []) {
      const lista = porPedido.get(d.pedido_id) ?? [];
      lista.push({
        id: d.id,
        pedido_id: d.pedido_id,
        nombre_item: d.nombre_item || "Ítem",
        cantidad: Number(d.cantidad || 1),
        subtotal: Number(d.subtotal || 0),
        notas_item: d.notas_item,
        created_at: d.created_at,
      });
      porPedido.set(d.pedido_id, lista);
    }

    setCategorias((cats ?? []) as CategoriaComanda[]);
    setProductos((prods ?? []) as ProductoComanda[]);
    setPedidos(
      (peds ?? []).map((p) => ({
        id: p.id,
        origen: p.origen,
        estado: p.estado,
        mesa_id: p.mesa_id,
        mesero_id: p.mesero_id,
        cliente_nombre: p.cliente_nombre,
        notas: p.notas,
        total: Number(p.total || 0),
        created_at: p.created_at,
        items: porPedido.get(p.id) ?? [],
      })),
    );
    setMesas((ms ?? []) as MesaComandaActiva[]);
    setMeseros((profs ?? []) as MeseroOpcion[]);
  }, []);

  useEffect(() => {
    void cargarTodo();
  }, [cargarTodo]);

  const pedidosLlevarHoy = useMemo(() => {
    return pedidos.filter((p) => {
      const esLlevar = p.origen === "llevar" || !p.mesa_id;
      return esLlevar && esHoyBolivia(p.created_at);
    });
  }, [pedidos]);

  const nombreCobradorLogueado = useMemo(() => {
    if (!usuarioActualId) return "Usuario en sesión";
    return (
      meseros.find((m) => m.id === usuarioActualId)?.nombre ||
      "Usuario en sesión"
    );
  }, [meseros, usuarioActualId]);

  const nombreAtendioPedido = useMemo(() => {
    if (!pedidoCobrar?.mesero_id) return "Otro usuario";
    return (
      meseros.find((m) => m.id === pedidoCobrar.mesero_id)?.nombre ||
      "Otro usuario"
    );
  }, [meseros, pedidoCobrar]);

  const esRelevoCobro = useMemo(() => {
    if (!pedidoCobrar?.mesero_id || !usuarioActualId) return false;
    return pedidoCobrar.mesero_id !== usuarioActualId;
  }, [pedidoCobrar, usuarioActualId]);

  function abrirModalCobroLlevar(ped: PedidoComanda) {
    const totalBase = Number(ped.total || 0);
    setMetodoPago("efectivo");
    setPropinaInput("");
    setMontoPagadoInput(totalBase > 0 ? totalBase.toFixed(2) : "");
    setMixtoEfectivoInput("");
    setMixtoQrInput("");
    setAsumeRelevoCobro(false);
    setPedidoCobrar(ped);
  }

  async function marcarComoEntregado(pedidoId: string) {
    if (marcandoId) return;
    setMarcandoId(pedidoId);
    setAviso(null);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("pedidos")
        .update({
          estado: "entregado",
          updated_at: new Date().toISOString(),
        })
        .eq("id", pedidoId);

      if (error) {
        setAviso({
          tipo: "error",
          texto: `No se pudo marcar como entregado: ${error.message}`,
        });
        return;
      }

      setPedidos((prev) =>
        prev.map((p) =>
          p.id === pedidoId ? { ...p, estado: "entregado" } : p,
        ),
      );
      setAviso({
        tipo: "ok",
        texto: "Pedido marcado como entregado.",
      });
    } finally {
      setMarcandoId(null);
    }
  }

  const subtotalCobro = Number(pedidoCobrar?.total || 0);
  const propinaNum = Math.max(0, Number(propinaInput) || 0);
  const totalCobroConPropina = subtotalCobro + propinaNum;
  const montoPagadoNum = Math.max(0, Number(montoPagadoInput) || 0);
  const cambioCobro =
    metodoPago === "efectivo" && montoPagadoInput.trim() !== ""
      ? montoPagadoNum - totalCobroConPropina
      : 0;

  const mixtoEfNum = Math.max(0, Number(mixtoEfectivoInput) || 0);
  const mixtoQrNum = Math.max(0, Number(mixtoQrInput) || 0);
  const sumaMixta = Number((mixtoEfNum + mixtoQrNum).toFixed(2));
  const diffMixto = Number((totalCobroConPropina - sumaMixta).toFixed(2));

  function confirmarCobroDirecto(e: React.FormEvent) {
    e.preventDefault();
    if (!pedidoCobrar || isPendingCobro) return;
    setAviso(null);

    if (esRelevoCobro && !asumeRelevoCobro) {
      setAviso({
        tipo: "error",
        texto: `Este pedido lo atendió ${nombreAtendioPedido}. Marca el cuadrito para asumir el cobro.`,
      });
      return;
    }

    if (
      metodoPago === "efectivo" &&
      montoPagadoInput.trim() !== "" &&
      montoPagadoNum < totalCobroConPropina
    ) {
      setAviso({
        tipo: "error",
        texto: `El monto entregado (Bs ${montoPagadoNum.toFixed(2)}) es menor al total (Bs ${totalCobroConPropina.toFixed(2)}).`,
      });
      return;
    }

    if (metodoPago === "mixto") {
      if (sumaMixta <= 0 || Math.abs(diffMixto) > 0.009) {
        setAviso({
          tipo: "error",
          texto: `El pago mixto debe sumar Bs ${totalCobroConPropina.toFixed(2)}. Llevas Bs ${sumaMixta.toFixed(2)}.`,
        });
        return;
      }
    }

    const idPedido = pedidoCobrar.id;
    const nombreCliente = pedidoCobrar.cliente_nombre || "Para llevar";
    const metodoActual = metodoPago;
    const propinaActual = propinaNum;
    const efActual = Number(mixtoEfNum.toFixed(2));
    const qrActual = Number(mixtoQrNum.toFixed(2));
    const cobradorIdActual = usuarioActualId || undefined;
    const relevoConfirmado = esRelevoCobro ? asumeRelevoCobro : false;

    const partesMixtasEnvio: PartePagoMixtoInput[] = [];
    if (metodoActual === "mixto") {
      if (efActual > 0) {
        partesMixtasEnvio.push({ metodo: "efectivo", monto: efActual });
      }
      if (qrActual > 0) {
        partesMixtasEnvio.push({ metodo: "qr", monto: qrActual });
      }
    }

    setPedidoCobrar(null);

    startTransitionCobro(async () => {
      const res = await cobrarCuentaEnCaja({
        pedidoId: idPedido,
        metodo: metodoActual,
        partesMixtas: metodoActual === "mixto" ? partesMixtasEnvio : undefined,
        propina: propinaActual,
        cobradorId: cobradorIdActual,
        asumeResponsabilidadRelevo: relevoConfirmado,
      });

      if (res?.error) {
        setAviso({ tipo: "error", texto: res.error });
        await cargarTodo();
        return;
      }

      setAviso({
        tipo: "ok",
        texto: `Cobrado (${metodoActual.toUpperCase()}) · ${nombreCliente} · Responsable: ${nombreCobradorLogueado}.`,
      });
      await cargarTodo();
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-white/10 bg-stone-900/80 p-4">
        <div>
          <h1 className="text-lg font-black text-white">
            🛍️ Pedidos para llevar de hoy
          </h1>
          <p className="text-xs text-stone-400">
            Cobra directo pedidos para llevar, marca entregas o registra uno
            nuevo · Sesión:{" "}
            <strong className="text-stone-200">{nombreCobradorLogueado}</strong>
          </p>
        </div>

        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="rounded-2xl bg-amber-400 px-4 py-2.5 text-xs font-black text-stone-950 transition hover:bg-amber-300 active:scale-95"
        >
          + Nuevo para llevar
        </button>
      </div>

      {aviso && (
        <div
          className={`rounded-2xl border px-4 py-2.5 text-xs font-bold ${
            aviso.tipo === "error"
              ? "border-rose-400/35 bg-rose-500/15 text-rose-200"
              : aviso.tipo === "alerta"
                ? "border-amber-400/35 bg-amber-400/15 text-amber-200"
                : "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
          }`}
        >
          {aviso.texto}
        </div>
      )}

      {pedidosLlevarHoy.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-white/10 bg-stone-900/40 p-8 text-center">
          <p className="text-sm font-bold text-stone-200">
            Aún no hay pedidos para llevar hoy
          </p>
          <p className="mt-1 text-xs text-stone-400">
            Toca &ldquo;+ Nuevo para llevar&rdquo; para registrar el primero.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {pedidosLlevarHoy.map((p) => {
            const yaEntregado = p.estado === "entregado";
            const yaPagado = p.estado === "pagado";

            return (
              <div
                key={p.id}
                className={`flex flex-col justify-between rounded-2xl border p-4 ${
                  yaPagado || yaEntregado
                    ? "border-emerald-400/30 bg-emerald-950/15"
                    : "border-amber-400/30 bg-stone-950/90"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-black text-white">
                      {p.cliente_nombre || "Para llevar"}
                    </p>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                        yaPagado || yaEntregado
                          ? "bg-emerald-400/20 text-emerald-300"
                          : "bg-amber-400/20 text-amber-200"
                      }`}
                    >
                      {p.estado}
                    </span>
                  </div>

                  <p className="mt-0.5 text-xs font-extrabold tabular-nums text-emerald-300">
                    Bs {Number(p.total || 0).toFixed(2)}
                  </p>

                  <ul className="mt-2.5 space-y-1 text-xs text-stone-200">
                    {p.items.map((it) => (
                      <li key={it.id}>
                        <strong className="text-amber-300">
                          {it.cantidad}×
                        </strong>{" "}
                        {it.nombre_item}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-4 flex flex-col gap-2 border-t border-white/[0.06] pt-2.5">
                  {!yaPagado && (
                    <button
                      type="button"
                      disabled={isPendingCobro}
                      onClick={() => abrirModalCobroLlevar(p)}
                      className="w-full rounded-xl bg-amber-400 py-2 text-xs font-black text-stone-950 transition hover:bg-amber-300 active:scale-[0.98] disabled:opacity-50"
                    >
                      💵 Cobrar pedido
                    </button>
                  )}

                  {yaEntregado ? (
                    <span className="block text-center text-xs font-extrabold text-emerald-300">
                      ✓ Entregado
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={marcandoId === p.id}
                      onClick={() => void marcarComoEntregado(p.id)}
                      className="w-full rounded-xl border border-emerald-400/40 bg-emerald-400/15 py-2 text-xs font-black text-emerald-200 transition hover:bg-emerald-400 hover:text-stone-950 active:scale-[0.98] disabled:opacity-50"
                    >
                      {marcandoId === p.id ? "Guardando…" : "Marcar entregado"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pedidoCobrar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={confirmarCobroDirecto}
            className="max-h-[92dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-3xl border border-white/10 bg-stone-900 p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2 border-b border-white/[0.08] pb-3">
              <div>
                <h3 className="text-base font-black text-white">
                  Cobrar · {pedidoCobrar.cliente_nombre || "Para llevar"}
                </h3>
                <p className="text-xs text-stone-400">
                  Consumo: Bs {subtotalCobro.toFixed(2)} · Total:{" "}
                  <strong className="text-emerald-300">
                    Bs {totalCobroConPropina.toFixed(2)}
                  </strong>
                </p>
                <p className="mt-0.5 text-[11px] text-amber-300">
                  Responsable de cobro:{" "}
                  <strong>{nombreCobradorLogueado}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPedidoCobrar(null)}
                className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-xs font-bold text-white"
              >
                ✕
              </button>
            </div>

            {esRelevoCobro && (
              <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-amber-400/35 bg-amber-950/25 p-3 text-xs text-amber-100">
                <input
                  type="checkbox"
                  checked={asumeRelevoCobro}
                  onChange={(e) => setAsumeRelevoCobro(e.target.checked)}
                  className="h-4 w-4 rounded accent-amber-400"
                />
                <span>
                  Asumo el cobro de este pedido que atendió{" "}
                  <strong>{nombreAtendioPedido}</strong>.
                </span>
              </label>
            )}

            <div className="grid grid-cols-3 gap-2">
              {(["efectivo", "qr", "mixto"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMetodoPago(m)}
                  className={`rounded-xl border py-2.5 text-xs font-black uppercase ${
                    metodoPago === m
                      ? "border-amber-400 bg-amber-400 text-stone-950"
                      : "border-white/10 bg-stone-950 text-stone-300"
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

            {metodoPago === "qr" && (
<<<<<<< HEAD
              <div className="flex items-center gap-3 rounded-2xl border border-sky-400/30 bg-sky-950/20 p-3">
                <img
                  src="/qr-cobro.png"
                  alt="QR de cobro"
                  className="h-20 w-20 shrink-0 rounded-xl bg-white object-contain p-1"
                />
                <div className="text-xs text-sky-100">
                  <p className="font-black">
                    Monto QR: Bs {totalCobroConPropina.toFixed(2)}
                  </p>
                  <p className="text-[11px] text-sky-300/80">
                    Confirma el cobro una vez verificado el pago.
                  </p>
                </div>
              </div>
=======
              <VisorQrCobro montoBs={totalCobroConPropina} />
>>>>>>> 7efc8b8981866ec6a473c21a77ce757b8ae1f1a5
            )}

            {metodoPago === "mixto" ? (
              <div className="space-y-2.5 rounded-2xl border border-white/10 bg-stone-950 p-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-stone-300">
                      Efectivo (Bs)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={mixtoEfectivoInput}
                      onChange={(e) => setMixtoEfectivoInput(e.target.value)}
                      placeholder="0.00"
                      className="w-full rounded-xl border border-white/10 bg-stone-900 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-stone-300">
                      QR (Bs)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={mixtoQrInput}
                      onChange={(e) => setMixtoQrInput(e.target.value)}
                      placeholder="0.00"
                      className="w-full rounded-xl border border-white/10 bg-stone-900 px-3 py-2 text-sm text-white"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-stone-400">
                  Suma: Bs {sumaMixta.toFixed(2)}{" "}
                  {Math.abs(diffMixto) < 0.009 && sumaMixta > 0
                    ? "· Cuadrado ✅"
                    : diffMixto > 0
                      ? `· Falta Bs ${diffMixto.toFixed(2)}`
                      : `· Excede Bs ${Math.abs(diffMixto).toFixed(2)}`}
                </p>

                {mixtoQrNum > 0 && (
                  <VisorQrCobro montoBs={mixtoQrNum} compacto />
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-stone-300">
                    Propina (Bs)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={propinaInput}
                    onChange={(e) => setPropinaInput(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-white/10 bg-stone-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                {metodoPago === "efectivo" && (
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-stone-300">
                      Paga con (Bs)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={montoPagadoInput}
                      onChange={(e) => setMontoPagadoInput(e.target.value)}
                      placeholder={totalCobroConPropina.toFixed(2)}
                      className="w-full rounded-xl border border-white/10 bg-stone-950 px-3 py-2 text-sm text-white"
                    />
                  </div>
                )}
              </div>
            )}

            {metodoPago === "efectivo" && montoPagadoInput.trim() !== "" && (
              <div className="flex items-center justify-between rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2 text-xs">
                <span className="font-bold text-stone-300">Cambio</span>
                <span
                  className={`font-black tabular-nums ${
                    cambioCobro < 0 ? "text-rose-400" : "text-emerald-300"
                  }`}
                >
                  {cambioCobro < 0
                    ? `Falta Bs ${Math.abs(cambioCobro).toFixed(2)}`
                    : `Bs ${cambioCobro.toFixed(2)}`}
                </span>
              </div>
            )}

            <button
              type="submit"
              disabled={isPendingCobro}
              className="w-full rounded-2xl bg-emerald-400 py-3 text-xs font-black text-stone-950 active:scale-[0.98] disabled:opacity-50"
            >
              {isPendingCobro ? "Cobrando…" : "Confirmar cobro para llevar"}
            </button>
          </form>
        </div>
      )}

      <ModalMenuComanda
        abierto={abierto}
        onCerrar={() => setAbierto(false)}
        mesaActiva={null}
        todasLasMesas={mesas}
        meseros={meseros}
        esLlevar={true}
        categorias={categorias}
        productos={productos}
        pedidos={pedidos}
        onPedidoActualizado={cargarTodo}
        onNotificar={setAviso}
      />
    </div>
  );
}