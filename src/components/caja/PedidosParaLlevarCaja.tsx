"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  cobrarCuentaEnCaja,
  type PartePagoMixtoInput,
} from "@/actions/caja.actions";

type ItemLlevar = {
  id: string;
  pedido_id: string;
  nombre_item: string;
  cantidad: number;
  subtotal: number;
  notas_item?: string | null;
};

type PedidoLlevar = {
  id: string;
  origen: string;
  estado: string;
  mesa_id?: string | null;
  mesero_id?: string | null;
  cliente_nombre?: string | null;
  total: number;
  created_at?: string;
  items: ItemLlevar[];
};

type MetodoLlevarCaja = "efectivo" | "qr" | "mixto";

export function PedidosParaLlevarCaja() {
  const [pedidosLlevar, setPedidosLlevar] = useState<PedidoLlevar[]>([]);
  const [pedidoSeleccionado, setPedidoSeleccionado] =
    useState<PedidoLlevar | null>(null);
  const [metodoPago, setMetodoPago] = useState<MetodoLlevarCaja>("efectivo");
  const [propinaInput, setPropinaInput] = useState("");
  const [mixtoEfectivoInput, setMixtoEfectivoInput] = useState("");
  const [mixtoQrInput, setMixtoQrInput] = useState("");
  const [aviso, setAviso] = useState<{
    tipo: "ok" | "error";
    texto: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  const cargarLlevar = useCallback(async () => {
    const supabase = createClient();
    const { data: pedidosData } = await supabase
      .from("pedidos")
      .select(
        "id, origen, estado, mesa_id, mesero_id, cliente_nombre, total, created_at",
      )
      .is("mesa_id", null)
      .in("estado", ["abierto", "en_cocina", "por_cobrar"])
      .order("created_at", { ascending: false });

    const lista = pedidosData ?? [];
    if (lista.length === 0) {
      setPedidosLlevar([]);
      return;
    }

    const ids = lista.map((p) => p.id);
    const { data: detallesData } = await supabase
      .from("detalle_pedidos")
      .select("id, pedido_id, nombre_item, cantidad, subtotal, notas_item")
      .in("pedido_id", ids);

    const porPedido = new Map<string, ItemLlevar[]>();
    for (const d of detallesData ?? []) {
      const arr = porPedido.get(d.pedido_id) ?? [];
      arr.push({
        id: d.id,
        pedido_id: d.pedido_id,
        nombre_item: d.nombre_item || "Ítem",
        cantidad: Number(d.cantidad || 1),
        subtotal: Number(d.subtotal || 0),
        notas_item: d.notas_item,
      });
      porPedido.set(d.pedido_id, arr);
    }

    setPedidosLlevar(
      lista.map((p) => ({
        id: p.id,
        origen: p.origen,
        estado: p.estado,
        mesa_id: p.mesa_id,
        mesero_id: p.mesero_id,
        cliente_nombre: p.cliente_nombre || "Para llevar",
        total: Number(p.total || 0),
        created_at: p.created_at,
        items: porPedido.get(p.id) ?? [],
      })),
    );
  }, []);

  useEffect(() => {
    void cargarLlevar();
    const supabase = createClient();
    const canal = supabase
      .channel(`caja-llevar-rt-${Date.now()}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "pedidos" },
        () => void cargarLlevar(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "detalle_pedidos" },
        () => void cargarLlevar(),
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(canal);
    };
  }, [cargarLlevar]);

  const subtotalModal = Number(pedidoSeleccionado?.total || 0);
  const propinaModalNum = Math.max(0, Number(propinaInput) || 0);
  const totalModalNum = Number((subtotalModal + propinaModalNum).toFixed(2));

  const efNum = Math.max(0, Number(mixtoEfectivoInput) || 0);
  const qrNum = Math.max(0, Number(mixtoQrInput) || 0);
  const sumaMixta = Number((efNum + qrNum).toFixed(2));
  const diffMixto = Number((totalModalNum - sumaMixta).toFixed(2));

  function confirmarCobroLlevar(e: React.FormEvent) {
    e.preventDefault();
    if (!pedidoSeleccionado) return;
    setAviso(null);

    if (metodoPago === "mixto") {
      if (sumaMixta <= 0 || Math.abs(diffMixto) > 0.009) {
        setAviso({
          tipo: "error",
          texto: `El pago mixto debe sumar Bs ${totalModalNum.toFixed(2)}.`,
        });
        return;
      }
    }

    const propina = propinaModalNum;
    const idPedido = pedidoSeleccionado.id;
    const nombreCliente = pedidoSeleccionado.cliente_nombre || "Para llevar";
    const metodoActual = metodoPago;
    const efLimpio = Number(efNum.toFixed(2));
    const qrLimpio = Number(qrNum.toFixed(2));

    const partesMixtasEnvio: PartePagoMixtoInput[] = [];
    if (metodoActual === "mixto") {
      if (efLimpio > 0) {
        partesMixtasEnvio.push({ metodo: "efectivo", monto: efLimpio });
      }
      if (qrLimpio > 0) {
        partesMixtasEnvio.push({ metodo: "qr", monto: qrLimpio });
      }
    }

    setPedidoSeleccionado(null);
    setPropinaInput("");
    setMixtoEfectivoInput("");
    setMixtoQrInput("");

    startTransition(async () => {
      const res = await cobrarCuentaEnCaja({
        pedidoId: idPedido,
        metodo: metodoActual,
        partesMixtas: metodoActual === "mixto" ? partesMixtasEnvio : undefined,
        propina,
      });

      if (res?.error) {
        setAviso({ tipo: "error", texto: res.error });
        await cargarLlevar();
        return;
      }

      setAviso({
        tipo: "ok",
        texto: `Cobrado (${metodoActual.toUpperCase()}) pedido para llevar: ${nombreCliente}`,
      });
      await cargarLlevar();
    });
  }

  return (
    <section className="space-y-4 rounded-3xl border border-amber-400/20 bg-stone-900/75 p-5 shadow-lg shadow-black/20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold text-white">
            🛍️ Pedidos para llevar pendientes de cobro
          </h2>
          <p className="text-xs text-stone-400">
            Pedidos independientes con código y nombre de quien recibe.
          </p>
        </div>
        <span className="rounded-full bg-amber-400/15 px-3 py-1 text-xs font-black tabular-nums text-amber-300">
          {pedidosLlevar.length}{" "}
          {pedidosLlevar.length === 1 ? "pedido" : "pedidos"}
        </span>
      </div>

      {aviso && (
        <div
          className={`rounded-2xl border px-4 py-2.5 text-xs font-bold ${
            aviso.tipo === "error"
              ? "border-rose-400/35 bg-rose-500/15 text-rose-200"
              : "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
          }`}
        >
          {aviso.texto}
        </div>
      )}

      {pedidosLlevar.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/10 py-6 text-center text-xs text-stone-400">
          No hay pedidos para llevar abiertos en este momento.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {pedidosLlevar.map((p) => (
            <div
              key={p.id}
              className="flex flex-col justify-between rounded-2xl border border-white/10 bg-stone-950 p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-black text-white">
                    {p.cliente_nombre || "Para llevar"}
                  </p>
                  <span className="text-sm font-black tabular-nums text-emerald-300">
                    Bs {Number(p.total || 0).toFixed(2)}
                  </span>
                </div>
                <ul className="mt-2 space-y-1 text-xs text-stone-300">
                  {p.items.map((it) => (
                    <li key={it.id}>
                      {it.cantidad}× {it.nombre_item}
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => {
                  setMetodoPago("efectivo");
                  setPropinaInput("");
                  setMixtoEfectivoInput("");
                  setMixtoQrInput("");
                  setPedidoSeleccionado(p);
                }}
                className="mt-3 w-full rounded-xl bg-amber-400 py-2 text-xs font-black text-stone-950 transition hover:bg-amber-300 active:scale-[0.98]"
              >
                Cobrar para llevar
              </button>
            </div>
          ))}
        </div>
      )}

      {pedidoSeleccionado && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={confirmarCobroLlevar}
            className="w-full max-w-md space-y-4 rounded-3xl border border-white/10 bg-stone-900 p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <div>
                <h3 className="text-base font-black text-white">
                  Cobrar · {pedidoSeleccionado.cliente_nombre || "Para llevar"}
                </h3>
                <p className="text-xs text-stone-400">
                  Total consumo: Bs {subtotalModal.toFixed(2)} · Total:{" "}
                  <strong className="text-emerald-300">
                    Bs {totalModalNum.toFixed(2)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPedidoSeleccionado(null)}
                className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-xs font-bold text-white"
              >
                ✕
              </button>
            </div>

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

            {metodoPago === "mixto" && (
              <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-white/10 bg-stone-950 p-3">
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
                <p className="col-span-2 text-[11px] text-stone-400">
                  Suma: Bs {sumaMixta.toFixed(2)}{" "}
                  {Math.abs(diffMixto) < 0.009 && sumaMixta > 0
                    ? "· Cuadrado ✅"
                    : diffMixto > 0
                      ? `· Falta Bs ${diffMixto.toFixed(2)}`
                      : `· Excede Bs ${Math.abs(diffMixto).toFixed(2)}`}
                </p>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-bold text-stone-300">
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

            <button
              type="submit"
              disabled={isPending}
              className="w-full rounded-2xl bg-emerald-400 py-3 text-xs font-black text-stone-950 active:scale-[0.98] disabled:opacity-50"
            >
              {isPending ? "Cobrando…" : "Confirmar pago para llevar"}
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
