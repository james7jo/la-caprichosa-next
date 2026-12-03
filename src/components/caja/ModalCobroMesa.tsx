"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  cobrarCuentaEnCaja,
  type PartePagoMixtoInput,
} from "@/actions/caja.actions";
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

<<<<<<< HEAD
const QR_COBRO_URL = "/qr-cobro.png";
=======
const QR_IMAGEN_SRC = "/qr-cobro.png";
>>>>>>> 7efc8b8981866ec6a473c21a77ce757b8ae1f1a5

const nomMesa = (m: Pick<MesaCobroItem, "nombre" | "numero">) =>
  m.nombre || `Mesa ${m.numero}`;

<<<<<<< HEAD
function TarjetaQrCobro({
  montoBs,
  titulo,
}: {
  montoBs: number;
  titulo: string;
}) {
  const [errorImagen, setErrorImagen] = useState(false);

  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-sky-400/30 bg-stone-900/90 p-3 text-center sm:p-3.5">
      <div className="flex w-full items-center justify-between gap-2 text-[11px]">
        <span className="truncate font-extrabold uppercase tracking-wider text-sky-300">
          {titulo}
        </span>
        <span className="shrink-0 font-black tabular-nums text-emerald-300">
=======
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
>>>>>>> 7efc8b8981866ec6a473c21a77ce757b8ae1f1a5
          Bs {montoBs.toFixed(2)}
        </span>
      </div>

<<<<<<< HEAD
      {errorImagen ? (
        <div className="grid h-40 w-40 max-w-full place-items-center rounded-2xl border border-dashed border-white/15 bg-stone-950 p-3 text-[11px] text-stone-400 sm:h-48 sm:w-48">
          No se encontró{" "}
          <code className="font-mono text-amber-300">{QR_COBRO_URL}</code>
        </div>
      ) : (
        <div className="rounded-2xl bg-white p-2 shadow-inner sm:p-2.5">
          <img
            src={QR_COBRO_URL}
            alt="Código QR para cobro"
            onError={() => setErrorImagen(true)}
            className="h-40 w-40 object-contain sm:h-48 sm:w-48"
          />
        </div>
      )}

      <p className="text-[11px] text-stone-400">
        Monto por QR:{" "}
        <strong className="tabular-nums text-white">
          Bs {montoBs.toFixed(2)}
        </strong>
=======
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
>>>>>>> 7efc8b8981866ec6a473c21a77ce757b8ae1f1a5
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
  const [asumeRelevo, setAsumeRelevo] = useState(false);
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
    setAsumeRelevo(false);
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
<<<<<<< HEAD
  const cobradorLogueadoId = usuarioActualId || "";
  const perfilCobradorLogueado =
    perfiles.find((p) => p.id === cobradorLogueadoId) ?? null;
  const nombreCobradorLogueado =
    perfilCobradorLogueado?.nombre || "Usuario en sesión";

  const esRelevo = Boolean(
    meseroOriginalId &&
    cobradorLogueadoId &&
    String(meseroOriginalId) !== String(cobradorLogueadoId),
=======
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
>>>>>>> 7efc8b8981866ec6a473c21a77ce757b8ae1f1a5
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

    if (!cobradorLogueadoId) {
      onNotificar({
        tipo: "error",
        texto: "No se detectó una sesión activa para registrar el cobro.",
      });
      return;
    }

    if (metodoPago === "mixto") {
      if (sumaMixtaNum <= 0 || Math.abs(diferenciaMixto) > 0.009) {
        onNotificar({
          tipo: "error",
          texto: `El pago mixto debe sumar Bs ${totalConPropina.toFixed(2)}.`,
        });
        return;
      }
    }

    if (esRelevo && !asumeRelevo) {
      onNotificar({
        tipo: "error",
        texto: `Marca el cuadrito para asumir el cobro de ${nomMesa(mesaCabeza)}.`,
      });
      return;
    }

<<<<<<< HEAD
=======
    const idCobradorFinal = cobradorIdInput || usuarioActualId || "";
    const perfilCob = perfiles.find((p) => p.id === idCobradorFinal);
    const nombreCobradorReal = perfilCob?.nombre || nombrePerfil(idCobradorFinal);
>>>>>>> 7efc8b8981866ec6a473c21a77ce757b8ae1f1a5
    const nombreMeseroAtendio = nombrePerfil(meseroOriginalId);

    const efLimpio = Number(mixtoEfectivoNum.toFixed(2));
    const qrLimpio = Number(mixtoQrNum.toFixed(2));
    const partesMixtasEnvio: PartePagoMixtoInput[] = [];
    if (metodoPago === "mixto") {
      if (efLimpio > 0) {
        partesMixtasEnvio.push({ metodo: "efectivo", monto: efLimpio });
      }
      if (qrLimpio > 0) {
        partesMixtasEnvio.push({ metodo: "qr", monto: qrLimpio });
      }
    }

    const notaMixto =
      metodoPago === "mixto"
        ? `Mixto: Efectivo Bs ${efLimpio.toFixed(2)} + QR Bs ${qrLimpio.toFixed(2)}`
        : null;

    const notaCombinada = [
      notaMixto,
      notaCobroInput.trim() || null,
      esRelevo
        ? `[RELEVO] Atendió: ${nombreMeseroAtendio} · Cobró: ${nombreCobradorLogueado}`
        : null,
    ]
      .filter(Boolean)
      .join(" · ");

    startTransition(async () => {
      const res = await cobrarCuentaEnCaja({
        pedidoId: pedido.id,
        metodo: metodoPago,
        partesMixtas: metodoPago === "mixto" ? partesMixtasEnvio : undefined,
        propina: propinaNum,
        cobradorId: cobradorLogueadoId,
        usernameCobrador: perfilCobradorLogueado?.username ?? null,
        asumeResponsabilidadRelevo: esRelevo ? asumeRelevo : false,
      });

      if (res?.error) {
        onNotificar({ tipo: "error", texto: res.error });
        return;
      }

      if (notaCombinada) {
        const supabase = createClient();
        await supabase
          .from("pedidos")
          .update({ notas: notaCombinada })
          .eq("id", pedido.id);
      }

      const cobradorConfirmado =
        (res && "cobradorNombre" in res && res.cobradorNombre) ||
        nombreCobradorLogueado;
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
          ? `Cobro por relevo registrado en ${nomMesa(mesaCabeza)} por ${cobradorConfirmado}. Enviado a estación.`
          : `Cobro registrado en ${nomMesa(mesaCabeza)} por ${cobradorConfirmado}. Mesa pasada a sucia.`,
      });
      await onCobroExitoso();
      router.refresh();
      onCerrar();
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-2 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onCerrar}
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleConfirmar}
        className="max-h-[94dvh] w-full max-w-lg space-y-3.5 overflow-y-auto overscroll-contain rounded-t-3xl border border-white/10 bg-stone-900 p-4 shadow-2xl sm:max-h-[90dvh] sm:space-y-4 sm:rounded-3xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <h3 className="truncate text-base font-black text-white sm:text-lg">
              Cobrar {nomMesa(mesaCabeza)}
            </h3>
            <p className="truncate text-xs text-stone-400">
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
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10 text-xs font-bold text-white hover:bg-white/15"
          >
            ✕
          </button>
        </div>

        <div className="rounded-2xl border border-white/10 bg-stone-950 p-3 sm:p-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-stone-400">
              Total a pagar (con propina)
            </span>
            <span className="text-xl font-black tabular-nums text-emerald-300 sm:text-2xl">
              Bs {totalConPropina.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
          {(["efectivo", "qr", "mixto"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMetodoPago(m)}
              className={`min-h-[42px] rounded-xl border px-2 py-2.5 text-[11px] font-black uppercase transition sm:text-xs ${
                metodoPago === m
                  ? "border-amber-400 bg-amber-400 text-stone-950"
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

<<<<<<< HEAD
        {metodoPago === "qr" && (
          <TarjetaQrCobro montoBs={totalConPropina} titulo="Cobro por QR" />
        )}
=======
        {metodoPago === "qr" && <VisorQrCobro montoBs={totalConPropina} />}
>>>>>>> 7efc8b8981866ec6a473c21a77ce757b8ae1f1a5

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
              onWheel={(e) => e.currentTarget.blur()}
              placeholder={totalConPropina.toFixed(2)}
              className="min-h-[42px] w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-sm font-bold tabular-nums text-white"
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
          <div className="space-y-3 rounded-2xl border border-amber-400/25 bg-stone-950 p-3 sm:p-3.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
                  onWheel={(e) => e.currentTarget.blur()}
                  placeholder="0.00"
                  className="min-h-[42px] w-full rounded-xl border border-white/10 bg-stone-900 px-3 py-2 text-xs font-bold tabular-nums text-white"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-[11px] font-bold text-sky-300">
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
                  onWheel={(e) => e.currentTarget.blur()}
                  placeholder="0.00"
                  className="min-h-[42px] w-full rounded-xl border border-sky-400/30 bg-stone-900 px-3 py-2 text-xs font-bold tabular-nums text-white"
                />
              </div>
            </div>

            {mixtoQrNum > 0 && (
              <TarjetaQrCobro
                montoBs={mixtoQrNum}
                titulo="QR (Monto a cobrar)"
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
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

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3">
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
              onWheel={(e) => e.currentTarget.blur()}
              placeholder="0.00"
              className="min-h-[42px] w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-xs font-bold tabular-nums text-white"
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
              className="min-h-[42px] w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-xs text-white"
            />
          </div>
        </div>

        <div className="space-y-2.5 rounded-2xl border border-amber-400/30 bg-stone-950 p-3 sm:p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase text-amber-300">
              Responsable del cobro
            </span>
            <span className="text-xs font-black text-white">
              {nombreCobradorLogueado}
            </span>
          </div>

          {esRelevo && (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-rose-400/35 bg-rose-500/10 p-3 text-xs font-bold text-white">
              <input
                type="checkbox"
                checked={asumeRelevo}
                onChange={(e) => setAsumeRelevo(e.target.checked)}
                className="h-4 w-4 shrink-0 rounded border-white/25 accent-emerald-400"
              />
              <span>
                Asumo el cobro de {nomMesa(mesaCabeza)} (atendió{" "}
                {nombrePerfil(meseroOriginalId)})
              </span>
            </label>
          )}
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="min-h-[46px] w-full rounded-2xl bg-gradient-to-r from-emerald-400 to-teal-500 py-3.5 text-xs font-black uppercase tracking-wide text-stone-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:opacity-50"
        >
          {isPending
            ? "Confirmando cobro..."
            : esRelevo
              ? `Asumir y cobrar ${nomMesa(mesaCabeza)}`
              : "Confirmar cobro"}
        </button>
      </form>
    </div>
  );
}