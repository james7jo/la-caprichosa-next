"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { cobrarCuentaEnCaja } from "@/actions/caja.actions";
import {
  esEstacionImpresionLocalActiva,
  imprimirReciboEnEstacion,
} from "@/lib/print/comanda-cocina";

export type MesaCobroItem = {
  id: string;
  numero: number;
  nombre?: string | null;
  zona: string;
  estado: string;
  habilitada: boolean;
  mesero_actual_id?: string | null;
  unida_con_id?: string | null;
};

export type ItemPedidoCobro = {
  id: string;
  pedido_id: string;
  nombre_item: string;
  cantidad: number;
  subtotal: number;
  notas_item?: string | null;
};

export type PedidoCobroItem = {
  id: string;
  origen: string;
  estado: string;
  mesa_id?: string | null;
  mesero_id?: string | null;
  cliente_nombre?: string | null;
  total: number;
  items: ItemPedidoCobro[];
};

export type PerfilCobrador = {
  id: string;
  nombre: string;
  username?: string | null;
  rol?: string | null;
};

export type MetodoCobroMesa = "efectivo" | "qr" | "mixto";

const QR_IMAGEN_SRC = "/qr-cobro.png";

const nomMesa = (m: Pick<MesaCobroItem, "nombre" | "numero">) =>
  m.nombre || `Mesa ${m.numero}`;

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

export function ModalCobroMesa({
  abierto,
  onCerrar,
  mesa,
  mesaCabeza,
  pedido,
  perfiles,
  usuarioActualId,
  onCobroExitoso,
  onNotificar,
}: {
  abierto: boolean;
  onCerrar: () => void;
  mesa: MesaCobroItem | null;
  mesaCabeza: MesaCobroItem | null;
  pedido: PedidoCobroItem | null;
  perfiles: PerfilCobrador[];
  usuarioActualId: string | null;
  onCobroExitoso: () => Promise<void> | void;
  onNotificar: (msg: {
    tipo: "ok" | "error" | "alerta";
    texto: string;
  }) => void;
}) {
  const router = useRouter();
  const [metodoPago, setMetodoPago] = useState<MetodoCobroMesa>("efectivo");
  const [propinaInput, setPropinaInput] = useState("");
  const [montoPagadoInput, setMontoPagadoInput] = useState("");
  const [mixtoEfectivoInput, setMixtoEfectivoInput] = useState("");
  const [mixtoQrInput, setMixtoQrInput] = useState("");
  const [notaCobroInput, setNotaCobroInput] = useState("");

  const [cobradorIdInput, setCobradorIdInput] = useState("");
  const [passwordCobradorInput, setPasswordCobradorInput] = useState("");
  const [asumeRelevo, setAsumeRelevo] = useState(false);
  const [motivoRelevoInput, setMotivoRelevoInput] = useState("");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!abierto) return;
    const totalBase = Number(pedido?.total || 0);
    setMetodoPago("efectivo");
    setPropinaInput("");
    setMontoPagadoInput(totalBase > 0 ? totalBase.toFixed(2) : "");
    setMixtoEfectivoInput("");
    setMixtoQrInput("");
    setNotaCobroInput("");
    setCobradorIdInput(usuarioActualId || "");
    setPasswordCobradorInput("");
    setAsumeRelevo(false);
    setMotivoRelevoInput("");
  }, [abierto, pedido?.id, pedido?.total, usuarioActualId]);

  if (!abierto || !mesa || !pedido || !mesaCabeza) return null;

  const subtotal = Number(pedido.total || 0);
  const propinaNum = Math.max(0, Number(propinaInput) || 0);
  const totalConPropina = Number((subtotal + propinaNum).toFixed(2));

  const montoPagadoNum = Math.max(0, Number(montoPagadoInput) || 0);
  const cambioEfectivo =
    metodoPago === "efectivo" && montoPagadoInput.trim() !== ""
      ? Number((montoPagadoNum - totalConPropina).toFixed(2))
      : null;

  const mixtoEfectivoNum = Math.max(0, Number(mixtoEfectivoInput) || 0);
  const mixtoQrNum = Math.max(0, Number(mixtoQrInput) || 0);
  const sumaMixtaNum = Number((mixtoEfectivoNum + mixtoQrNum).toFixed(2));
  const diferenciaMixto = Number((totalConPropina - sumaMixtaNum).toFixed(2));

  const meseroOriginalId =
    pedido.mesero_id || mesaCabeza.mesero_actual_id || null;
  const cobradorSeleccionadoId = cobradorIdInput || usuarioActualId || "";

  const esMismoUsuarioQueAtendio = Boolean(
    usuarioActualId &&
      cobradorSeleccionadoId === usuarioActualId &&
      (!meseroOriginalId || String(meseroOriginalId) === String(usuarioActualId)),
  );
  const requierePassword = !esMismoUsuarioQueAtendio;

  const esRelevo = Boolean(
    meseroOriginalId &&
      cobradorSeleccionadoId &&
      String(meseroOriginalId) !== String(cobradorSeleccionadoId),
  );

  const nombrePerfil = (id?: string | null) =>
    id
      ? perfiles.find((p) => p.id === id)?.nombre || "Personal"
      : "Sin asignar";

  function autocompletarQrMixto() {
    const restante = Math.max(
      0,
      Number((totalConPropina - mixtoEfectivoNum).toFixed(2)),
    );
    setMixtoQrInput(restante > 0 ? restante.toFixed(2) : "");
  }

  function handleConfirmar(e: React.FormEvent) {
    e.preventDefault();
    if (!pedido || !mesaCabeza) return;

    if (metodoPago === "mixto") {
      if (sumaMixtaNum <= 0 || Math.abs(diferenciaMixto) > 0.009) {
        onNotificar({
          tipo: "error",
          texto: `El pago mixto debe sumar Bs ${totalConPropina.toFixed(2)}.`,
        });
        return;
      }
    }

    if (requierePassword && !passwordCobradorInput.trim()) {
      onNotificar({
        tipo: "error",
        texto:
          "Ingresa la contraseña del cobrador porque no coincide con tu sesión en esta mesa.",
      });
      return;
    }

    if (esRelevo && !asumeRelevo) {
      onNotificar({
        tipo: "error",
        texto: "Confirma que asumes la responsabilidad del cobro por relevo.",
      });
      return;
    }

    const idCobradorFinal = cobradorIdInput || usuarioActualId || "";
    const perfilCob = perfiles.find((p) => p.id === idCobradorFinal);
    const nombreCobradorReal = perfilCob?.nombre || nombrePerfil(idCobradorFinal);
    const nombreMeseroAtendio = nombrePerfil(meseroOriginalId);

    const notaCombinada = [
      notaCobroInput.trim() || null,
      esRelevo
        ? `[RELEVO] Atendió: ${nombreMeseroAtendio} · Cobró: ${nombreCobradorReal}${
            motivoRelevoInput.trim()
              ? ` · Motivo: ${motivoRelevoInput.trim()}`
              : ""
          }`
        : null,
    ]
      .filter(Boolean)
      .join(" | ");

    startTransition(async () => {
      const metodoEnvio = metodoPago === "mixto" ? "efectivo" : metodoPago;
      const res = await cobrarCuentaEnCaja({
        pedidoId: pedido.id,
        metodo: metodoEnvio,
        propina: propinaNum,
        password: requierePassword ? passwordCobradorInput : "",
        cobradorId: idCobradorFinal || undefined,
        usernameCobrador: perfilCob?.username ?? null,
        asumeResponsabilidadRelevo: esRelevo ? asumeRelevo : false,
        motivoRelevo: esRelevo ? motivoRelevoInput.trim() || null : null,
      });

      if (res?.error) {
        onNotificar({ tipo: "error", texto: res.error });
        return;
      }

      const supabase = createClient();

      if (metodoPago === "mixto" && mixtoEfectivoNum > 0 && mixtoQrNum > 0) {
        await supabase.from("cobros").delete().eq("pedido_id", pedido.id);
        await supabase.from("cobros").insert([
          {
            pedido_id: pedido.id,
            mesero_id: meseroOriginalId,
            registrado_por: idCobradorFinal || null,
            metodo: "efectivo",
            monto: mixtoEfectivoNum,
            propina: propinaNum,
            validado_en_caja: true,
            validado_por: idCobradorFinal || null,
            validado_en: new Date().toISOString(),
          },
          {
            pedido_id: pedido.id,
            mesero_id: meseroOriginalId,
            registrado_por: idCobradorFinal || null,
            metodo: "qr",
            monto: mixtoQrNum,
            propina: 0,
            validado_en_caja: true,
            validado_por: idCobradorFinal || null,
            validado_en: new Date().toISOString(),
          },
        ]);
      }

      if (notaCombinada) {
        await supabase
          .from("pedidos")
          .update({ notas: notaCombinada })
          .eq("id", pedido.id);
      }

      const cobradorConfirmado =
        (res && "cobradorNombre" in res && res.cobradorNombre) ||
        nombreCobradorReal;
      const meseroConfirmado =
        (res && "meseroOriginalNombre" in res && res.meseroOriginalNombre) ||
        nombreMeseroAtendio;
      const huboRelevoConfirmado = Boolean(
        (res && "esRelevo" in res && res.esRelevo) || esRelevo,
      );

      const forzarSinAutoImprimir =
        huboRelevoConfirmado || !esEstacionImpresionLocalActiva();

      void imprimirReciboEnEstacion({
        pedidoId: pedido.id,
        mesaId: mesaCabeza.id,
        destino: nomMesa(mesaCabeza),
        entregaA: `Cobrado en: ${nomMesa(mesaCabeza)}`,
        mesero: meseroConfirmado,
        cobradoPor: cobradorConfirmado,
        metodo: metodoPago,
        subtotal,
        propina: propinaNum,
        total: totalConPropina,
        montoPagado:
          metodoPago === "efectivo" && montoPagadoInput.trim() !== ""
            ? montoPagadoNum
            : metodoPago === "mixto"
              ? sumaMixtaNum
              : null,
        cambio:
          metodoPago === "efectivo" &&
          montoPagadoInput.trim() !== "" &&
          cambioEfectivo !== null &&
          cambioEfectivo >= 0
            ? cambioEfectivo
            : null,
        nota: notaCombinada || null,
        items: pedido.items.map((it) => ({
          nombre: it.nombre_item,
          cantidad: it.cantidad,
          subtotal: Number(it.subtotal || 0),
          notas: it.notas_item,
        })),
        soloRemoto: forzarSinAutoImprimir,
      }).catch(() => null);

      onCobroExitoso();
      onNotificar({
        tipo: "ok",
        texto: huboRelevoConfirmado
          ? `Cobro por relevo registrado en ${nomMesa(mesaCabeza)} por ${cobradorConfirmado}. Enviado a estación para imprimir.`
          : `Cobro registrado en ${nomMesa(mesaCabeza)} por ${cobradorConfirmado}. Mesa pasada a sucia.`,
      });
      await onCobroExitoso();
      router.refresh();
      onCerrar();
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onCerrar}
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleConfirmar}
        className="max-h-[92dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-3xl border border-white/10 bg-stone-900 p-5 shadow-2xl sm:rounded-3xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-black text-white">
              Cobrar {nomMesa(mesaCabeza)}
            </h3>
            <p className="text-xs text-stone-400">
              Atendió:{" "}
              <span className="font-bold text-stone-200">
                {nombrePerfil(meseroOriginalId)}
              </span>{" "}
              · Consumo: Bs {subtotal.toFixed(2)}
            </p>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            className="rounded-xl bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/15"
          >
            ✕
          </button>
        </div>

        <div className="rounded-2xl border border-white/10 bg-stone-950 p-3.5">
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-semibold text-stone-400">
              Total a pagar (con propina)
            </span>
            <span className="text-2xl font-black tabular-nums text-emerald-300">
              Bs {totalConPropina.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(["efectivo", "qr", "mixto"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMetodoPago(m)}
              className={`rounded-xl border py-2.5 text-xs font-black uppercase transition ${
                metodoPago === m
                  ? "border-amber-400 bg-amber-400 text-stone-950"
                  : "border-white/10 bg-stone-950 text-stone-300 hover:border-white/25"
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        {metodoPago === "qr" && <VisorQrCobro montoBs={totalConPropina} />}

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
              placeholder={totalConPropina.toFixed(2)}
              className="w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-sm font-bold tabular-nums text-white"
            />
            {cambioEfectivo !== null && (
              <p
                className={`text-xs font-bold tabular-nums ${
                  cambioEfectivo >= 0 ? "text-emerald-300" : "text-rose-300"
                }`}
              >
                {cambioEfectivo >= 0
                  ? `Cambio: Bs ${cambioEfectivo.toFixed(2)}`
                  : `Faltan Bs ${Math.abs(cambioEfectivo).toFixed(2)}`}
              </p>
            )}
          </div>
        )}

        {metodoPago === "mixto" && (
          <div className="space-y-2.5 rounded-2xl border border-amber-400/25 bg-stone-950 p-3.5">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-stone-400">
                  Efectivo (Bs)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={mixtoEfectivoInput}
                  onChange={(e) => setMixtoEfectivoInput(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-xl border border-white/10 bg-stone-900 px-3 py-2 text-xs font-bold tabular-nums text-white"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-[11px] font-bold text-stone-400">
                    QR (Bs)
                  </label>
                  <button
                    type="button"
                    onClick={autocompletarQrMixto}
                    className="text-[10px] font-bold text-amber-300 hover:underline"
                  >
                    Completar
                  </button>
                </div>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={mixtoQrInput}
                  onChange={(e) => setMixtoQrInput(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-xl border border-white/10 bg-stone-900 px-3 py-2 text-xs font-bold tabular-nums text-white"
                />
              </div>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-stone-400">
                Suma: Bs {sumaMixtaNum.toFixed(2)} / Bs{" "}
                {totalConPropina.toFixed(2)}
              </span>
              <span
                className={`font-bold ${
                  Math.abs(diferenciaMixto) < 0.009 && sumaMixtaNum > 0
                    ? "text-emerald-300"
                    : "text-amber-300"
                }`}
              >
                {Math.abs(diferenciaMixto) < 0.009 && sumaMixtaNum > 0
                  ? "Cuadrado"
                  : diferenciaMixto > 0
                    ? `Falta Bs ${diferenciaMixto.toFixed(2)}`
                    : `Excede Bs ${Math.abs(diferenciaMixto).toFixed(2)}`}
              </span>
            </div>

            {mixtoQrNum > 0 && <VisorQrCobro montoBs={mixtoQrNum} compacto />}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
              className="w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-xs font-bold tabular-nums text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-stone-300">
              Nota de cobro (opcional)
            </label>
            <input
              type="text"
              value={notaCobroInput}
              onChange={(e) => setNotaCobroInput(e.target.value)}
              placeholder="Ej. billete de 100"
              className="w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-xs text-white"
            />
          </div>
        </div>

        <div className="space-y-2.5 rounded-2xl border border-amber-400/30 bg-stone-950 p-3.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-extrabold uppercase text-amber-300">
              Credencial de quien cobra
            </p>
            {esMismoUsuarioQueAtendio && (
              <span className="rounded-full bg-emerald-400/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                Misma sesión · Sin clave
              </span>
            )}
          </div>

          <select
            value={cobradorSeleccionadoId}
            onChange={(e) => {
              setCobradorIdInput(e.target.value);
              setPasswordCobradorInput("");
              setAsumeRelevo(false);
            }}
            className="w-full rounded-xl border border-white/10 bg-stone-900 px-3 py-2.5 text-xs font-bold text-white"
          >
            {perfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>

          {requierePassword && (
            <div className="space-y-2 pt-1">
              <input
                type="password"
                required
                value={passwordCobradorInput}
                onChange={(e) => setPasswordCobradorInput(e.target.value)}
                placeholder={`Contraseña de ${nombrePerfil(cobradorSeleccionadoId)} *`}
                className="w-full rounded-xl border border-amber-400/40 bg-stone-900 px-3 py-2.5 text-xs text-white"
              />
            </div>
          )}

          {esRelevo && (
            <div className="space-y-2 rounded-xl border border-rose-400/35 bg-rose-500/10 p-3 text-xs">
              <p className="font-bold text-rose-200">
                Relevo de cobro: esta mesa fue atendida por{" "}
                {nombrePerfil(meseroOriginalId)}.
              </p>
              <label className="flex items-start gap-2 font-bold text-white">
                <input
                  type="checkbox"
                  checked={asumeRelevo}
                  onChange={(e) => setAsumeRelevo(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Confirmo que asumo la responsabilidad de cobrar esta mesa.
                </span>
              </label>
              <input
                type="text"
                value={motivoRelevoInput}
                onChange={(e) => setMotivoRelevoInput(e.target.value)}
                placeholder="Motivo del relevo (opcional)"
                className="w-full rounded-lg border border-white/10 bg-stone-950 px-3 py-2 text-xs text-white"
              />
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="w-full rounded-2xl bg-gradient-to-r from-emerald-400 to-teal-500 py-3.5 text-xs font-black uppercase tracking-wide text-stone-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:opacity-50"
        >
          {isPending
            ? "Confirmando cobro..."
            : esRelevo
              ? "Confirmar cobro por relevo"
              : "Confirmar cobro e imprimir recibo"}
        </button>
      </form>
    </div>
  );
}