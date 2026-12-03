"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  construirNotaReserva,
  formatearHoraInputAFormatoBo,
  obtenerFechaHoraInputBolivia,
  sumarMinutosAHoraInput,
  type OpcionLlegadaRapida,
} from "@/lib/reservas-pos";
import {
  enviarComandaCocina,
  esEstacionImpresionLocalActiva,
  formatearHoraBolivia,
} from "@/lib/print/comanda-cocina";
import { CatalogoMenuPanel } from "@/components/mesas/CatalogoMenuPanel";
import {
  TicketComandaPanel,
  type LineaTicketComanda,
} from "@/components/mesas/TicketComandaPanel";

export type MesaReservaItem = {
  id: string;
  numero: number;
  nombre?: string | null;
  zona: string;
  estado: string;
  habilitada: boolean;
  mesero_actual_id?: string | null;
  unida_con_id?: string | null;
};

export type CategoriaReserva = {
  id: string;
  nombre: string;
  emoji?: string | null;
  label?: string | null;
};

export type ProductoReserva = {
  id: string;
  nombre: string;
  categoria: string;
  precio_base: number;
  imagen_url?: string | null;
  stock_actual?: number | null;
  controlar_stock?: boolean | null;
  activo?: boolean | null;
  linea_negocio?: string | null;
  tipo_item?: string | null;
};

type Aviso = { tipo: "ok" | "error" | "alerta"; texto: string };
type Borrador = Record<string, number>;
type Vista = "fotos" | "lista";
type EstadoPagoReserva = "vendran_a_pagar" | "ya_pagaron_qr";

const EMPTY_BORRADOR: Borrador = {};
const CLAVE_VISTA = "comanda-vista";

const OPCIONES_LLEGADA: {
  id: OpcionLlegadaRapida;
  label: string;
  mins: number;
}[] = [
  { id: "15m", label: "15m", mins: 15 },
  { id: "30m", label: "30m", mins: 30 },
  { id: "1h", label: "1h", mins: 60 },
  { id: "2h", label: "2h", mins: 120 },
];

const fmtBs = (n: number) => `Bs ${Number(n || 0).toFixed(2)}`;
const norm = (s: string) => s.trim().toLowerCase();
const urlMini = (url: string) => url;

function resolverLineaNegocio(
  prod?: ProductoReserva,
): "parrilla" | "hamburguesas" {
  const raw = norm(prod?.linea_negocio || "");
  if (raw === "hamburguesas" || raw === "parrilla") {
    return raw;
  }
  const cat = norm(prod?.categoria || "");
  if (
    cat.includes("hamburg") ||
    cat.includes("rapida") ||
    cat.includes("rápida")
  ) {
    return "hamburguesas";
  }
  return "parrilla";
}

export function ModalReservaComanda({
  abierto,
  mesaInicialId,
  onCerrar,
  mesas,
  categorias,
  productos,
  usuarioId,
  nombreOperador,
  onGuardado,
  onNotificar,
}: {
  abierto: boolean;
  mesaInicialId?: string | null;
  unirInicial?: boolean;
  onCerrar: () => void;
  mesas: MesaReservaItem[];
  categorias: CategoriaReserva[];
  productos: ProductoReserva[];
  usuarioId: string;
  nombreOperador: string;
  onGuardado: () => Promise<void> | void;
  onNotificar: (msg: {
    tipo: "ok" | "error" | "alerta";
    texto: string;
  }) => void;
}) {
  const router = useRouter();

  const [pasoDatosAbierto, setPasoDatosAbierto] = useState(true);
  const [clienteReserva, setClienteReserva] = useState("");
  const [notaReserva, setNotaReserva] = useState("");
  const [atajoActivo, setAtajoActivo] = useState<OpcionLlegadaRapida | null>(
    "30m",
  );
  const [horaLlegadaInput, setHoraLlegadaInput] = useState("");
  const [estadoPagoReserva, setEstadoPagoReserva] =
    useState<EstadoPagoReserva>("vendran_a_pagar");

  const [catFiltro, setCatFiltro] = useState("Todas");
  const [busqueda, setBusqueda] = useState("");
  const [vista, setVista] = useState<Vista>("fotos");
  const [verPedido, setVerPedido] = useState(false);
  const [confirmarSalida, setConfirmarSalida] = useState(false);

  const [borrador, setBorradores] = useState<Record<string, Borrador>>({});
  const [mandando, setMandando] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);

  const enviandoRef = useRef(false);
  const onNotificarRef = useRef(onNotificar);
  const onGuardadoRef = useRef(onGuardado);
  onNotificarRef.current = onNotificar;
  onGuardadoRef.current = onGuardado;

  const mesaPrincipal = useMemo(
    () =>
      mesaInicialId
        ? (mesas.find((m) => m.id === mesaInicialId) ?? null)
        : null,
    [mesaInicialId, mesas],
  );

  const esReservaParaRecoger = !mesaPrincipal;

  const mesasUnidasALaPrincipal = useMemo(
    () =>
      mesaPrincipal
        ? mesas.filter((m) => m.unida_con_id === mesaPrincipal.id)
        : [],
    [mesaPrincipal, mesas],
  );

  const etiquetaGrupo = useMemo(() => {
    if (!mesaPrincipal) return "Reserva para recoger";
    const grupo = [mesaPrincipal, ...mesasUnidasALaPrincipal];
    return grupo.map((m) => m.nombre || `Mesa ${m.numero}`).join(" + ");
  }, [mesaPrincipal, mesasUnidasALaPrincipal]);

  const clave = mesaPrincipal?.id ?? "reserva-recoger";
  const borradorActual: Borrador = borrador[clave] ?? EMPTY_BORRADOR;

  const productosActivos = useMemo(
    () => productos.filter((p) => p.activo !== false),
    [productos],
  );
  const porId = useMemo(
    () => new Map(productos.map((p) => [p.id, p])),
    [productos],
  );
  const emojiCategoria = useMemo(() => {
    const m = new Map<string, string>();
    categorias.forEach((c) => m.set(c.nombre, c.emoji || "🍽️"));
    return m;
  }, [categorias]);

  const cantidades = useMemo(() => {
    const m = new Map<string, number>();
    for (const [id, n] of Object.entries(borradorActual)) {
      if (Number(n) > 0) m.set(id, Number(n));
    }
    return m;
  }, [borradorActual]);

  const lineas = useMemo<LineaTicketComanda[]>(() => {
    const arr: LineaTicketComanda[] = [];
    for (const [id, n] of Object.entries(borradorActual)) {
      const cant = Number(n || 0);
      const prod = porId.get(id);
      if (!prod || cant <= 0) continue;
      arr.push({
        key: `r:${id}`,
        nombre: prod.nombre,
        cantidad: cant,
        subtotal: Number(prod.precio_base || 0) * cant,
        prodId: id,
        nuevo: true,
        comandaEnviada: false,
        bloqueadoEnCocina: false,
        puedeEditar: true,
      });
    }
    return arr;
  }, [borradorActual, porId]);

  const unidadesBorrador: number = useMemo(
    () =>
      Object.values(borradorActual).reduce<number>(
        (s, n) => s + Number(n || 0),
        0,
      ),
    [borradorActual],
  );

  const totalAcumulado = useMemo(
    () =>
      Number(
        lineas.reduce((acc, l) => acc + Number(l.subtotal || 0), 0).toFixed(2),
      ),
    [lineas],
  );

  const horaLlegadaBo = formatearHoraInputAFormatoBo(horaLlegadaInput);

  const notificar = useCallback((tipo: Aviso["tipo"], texto: string) => {
    setAviso({ tipo, texto });
    onNotificarRef.current({ tipo, texto });
  }, []);

  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(
      () => setAviso(null),
      aviso.tipo === "error" ? 5000 : 3000,
    );
    return () => clearTimeout(t);
  }, [aviso]);

  useEffect(() => {
    try {
      const v = localStorage.getItem(CLAVE_VISTA);
      if (v === "fotos" || v === "lista") setVista(v);
    } catch {
      /* sin almacenamiento */
    }
  }, []);

  function cambiarVista() {
    const sig: Vista = vista === "fotos" ? "lista" : "fotos";
    setVista(sig);
    try {
      localStorage.setItem(CLAVE_VISTA, sig);
    } catch {
      /* sin almacenamiento */
    }
  }

  useEffect(() => {
    if (!abierto) {
      setVerPedido(false);
      setConfirmarSalida(false);
      setAviso(null);
      enviandoRef.current = false;
      return;
    }

    const inicial = obtenerFechaHoraInputBolivia(30);
    setPasoDatosAbierto(true);
    setClienteReserva("");
    setNotaReserva("");
    setAtajoActivo("30m");
    setHoraLlegadaInput(inicial.horaInput);
    setEstadoPagoReserva("vendran_a_pagar");
    setCatFiltro("Todas");
    setBusqueda("");
    setVerPedido(false);
    setConfirmarSalida(false);
    setAviso(null);
    enviandoRef.current = false;
  }, [abierto, mesaInicialId]);

  function aplicarAtajo(op: { id: OpcionLlegadaRapida; mins: number }) {
    const calc = sumarMinutosAHoraInput(op.mins);
    setAtajoActivo(op.id);
    setHoraLlegadaInput(calc.horaInput);
  }

  function sumar(id: string) {
    const prod = porId.get(id);
    if (!prod) return;
    if (prod.controlar_stock) {
      const ya = Number(borradorActual[id] || 0);
      if (ya >= Number(prod.stock_actual ?? 0)) {
        notificar("alerta", `Stock límite alcanzado para "${prod.nombre}".`);
        return;
      }
    }
    setBorradores((prev) => {
      const actual = prev[clave] ?? {};
      return {
        ...prev,
        [clave]: { ...actual, [id]: Number(actual[id] || 0) + 1 },
      };
    });
    try {
      navigator.vibrate?.(8);
    } catch {
      /* sin vibración */
    }
  }

  function restar(id: string) {
    setBorradores((prev) => {
      const actual = prev[clave];
      if (!actual || !actual[id]) return prev;
      const sig = { ...actual };
      if (Number(sig[id]) > 1) sig[id] = Number(sig[id]) - 1;
      else delete sig[id];
      return { ...prev, [clave]: sig };
    });
  }

  const accionesRef = useRef({ sumar, restar });
  accionesRef.current = { sumar, restar };
  const onSumar = useCallback(
    (id: string) => accionesRef.current.sumar(id),
    [],
  );
  const onRestar = useCallback(
    (id: string) => accionesRef.current.restar(id),
    [],
  );

  function enterEnBusqueda() {
    const q = norm(busqueda);
    const primero = productosActivos.find((p) => {
      const okCat = catFiltro === "Todas" || p.categoria === catFiltro;
      return okCat && (!q || p.nombre.toLowerCase().includes(q));
    });
    if (!primero) return;
    sumar(primero.id);
    setBusqueda("");
  }

  function pedirCerrar() {
    if (unidadesBorrador > 0) {
      setConfirmarSalida(true);
      return;
    }
    setVerPedido(false);
    onCerrar();
  }

  function descartarYSalir() {
    setBorradores((prev) => {
      const sig = { ...prev };
      delete sig[clave];
      return sig;
    });
    setConfirmarSalida(false);
    setVerPedido(false);
    onCerrar();
  }

  async function mandarComandaReserva() {
    if (enviandoRef.current || mandando || lineas.length === 0) return;

    if (!horaLlegadaInput.trim()) {
      setPasoDatosAbierto(true);
      notificar("alerta", "Indica a qué hora llega o recoge la reserva.");
      return;
    }

    enviandoRef.current = true;
    setMandando(true);

    const pagadoQr =
      esReservaParaRecoger && estadoPagoReserva === "ya_pagaron_qr";
    const etiquetaPago = esReservaParaRecoger
      ? pagadoQr
        ? "PAGADO POR QR (RESERVA RECOGER)"
        : "PENDIENTE COBRO EN LLEVAR (RESERVA RECOGER)"
      : "RESERVA MESA";

    const extraGrupo =
      mesasUnidasALaPrincipal.length > 0 ? `Mesas: ${etiquetaGrupo}` : "";
    const notaCompleta = construirNotaReserva({
      clienteNombre: clienteReserva,
      horaLlegadaBo,
      notaExtra: [etiquetaPago, notaReserva.trim(), extraGrupo]
        .filter(Boolean)
        .join(" · "),
    });

    const quien = clienteReserva.trim() || "Cliente";
    const destinoTexto = mesaPrincipal
      ? `RESERVA · ${etiquetaGrupo} (${horaLlegadaBo})`
      : `PARA LLEVAR · RESERVA ${quien} (${horaLlegadaBo})`;

    const nombreClienteBd = mesaPrincipal
      ? clienteReserva.trim()
        ? `Reserva · ${clienteReserva.trim()}`
        : "Reserva"
      : pagadoQr
        ? `Reserva Recoger (PAGADO QR) · ${quien}`
        : `Reserva Recoger (COBRAR) · ${quien}`;

    try {
      const supabase = createClient();
      const ahoraIso = new Date().toISOString();

      const { data: pedidoCreado, error: pedErr } = await supabase
        .from("pedidos")
        .insert({
          origen: mesaPrincipal ? "salon" : "llevar",
          estado: pagadoQr ? "pagado" : "abierto",
          mesa_id: mesaPrincipal ? mesaPrincipal.id : null,
          mesero_id: usuarioId || null,
          cliente_nombre: nombreClienteBd,
          total: totalAcumulado,
          notas: notaCompleta,
          created_at: ahoraIso,
          updated_at: ahoraIso,
        })
        .select("id")
        .single();

      if (pedErr || !pedidoCreado) {
        notificar("error", pedErr?.message || "No se pudo guardar la reserva.");
        return;
      }

      if (pagadoQr && totalAcumulado > 0) {
        await supabase.from("cobros").insert({
          pedido_id: pedidoCreado.id,
          mesero_id: usuarioId || null,
          registrado_por: usuarioId || null,
          metodo: "qr",
          monto: totalAcumulado,
          propina: 0,
          validado_en_caja: true,
          validado_por: usuarioId || null,
          validado_en: ahoraIso,
          created_at: ahoraIso,
        });
      }

      const detallesRows = lineas.map((l) => {
        const prod = l.prodId ? porId.get(l.prodId) : undefined;
        const precioUnit =
          l.cantidad > 0 ? Number((l.subtotal / l.cantidad).toFixed(2)) : 0;

        return {
          pedido_id: pedidoCreado.id,
          menu_item_id: l.prodId || null,
          nombre_item: l.nombre,
          cantidad: l.cantidad,
          precio_unitario: precioUnit,
          subtotal: Number(l.subtotal.toFixed(2)),
          notas_item: esReservaParaRecoger
            ? `[RESERVA RECOGER ${horaLlegadaBo} · ${pagadoQr ? "PAGADO QR" : "POR COBRAR"}]`
            : `[RESERVA ${horaLlegadaBo}]`,
          linea_negocio: resolverLineaNegocio(prod),
          created_at: ahoraIso,
        };
      });

      const { error: detErr } = await supabase
        .from("detalle_pedidos")
        .insert(detallesRows);

      if (detErr) {
        notificar("error", detErr.message);
        return;
      }

      if (mesaPrincipal) {
        await supabase
          .from("mesas")
          .update({
            estado: "reservada",
            mesero_actual_id: usuarioId || null,
            updated_at: ahoraIso,
          })
          .eq("id", mesaPrincipal.id);

        for (const sec of mesasUnidasALaPrincipal) {
          await supabase
            .from("mesas")
            .update({
              estado: "reservada",
              mesero_actual_id: usuarioId || null,
              updated_at: ahoraIso,
            })
            .eq("id", sec.id);
        }
      }

      const horaEnvio = formatearHoraBolivia(ahoraIso);
      void enviarComandaCocina({
        pedidoId: pedidoCreado.id,
        mesaId: mesaPrincipal ? mesaPrincipal.id : null,
        mesero: nombreOperador,
        destino: destinoTexto,
        entregaA: `RESERVA · ${horaLlegadaBo}${
          mesaPrincipal ? ` · ${etiquetaGrupo}` : ` · Recoger (${quien})`
        }${esReservaParaRecoger ? (pagadoQr ? " · PAGADO QR" : " · POR COBRAR") : ""}`,
        horaEnvio,
        items: lineas.map((l, idx) => ({
          id: `${pedidoCreado.id}-${idx}`,
          nombre: `[RESERVA ${horaLlegadaBo}] ${l.nombre}`,
          cantidad: l.cantidad,
          notas:
            [
              esReservaParaRecoger
                ? pagadoQr
                  ? "PAGADO QR"
                  : "COBRAR AL RECOGER"
                : null,
              clienteReserva.trim() ? `Cliente: ${clienteReserva.trim()}` : "",
              notaReserva.trim(),
            ]
              .filter(Boolean)
              .join(" · ") || null,
          horaPedido: horaEnvio,
          recienPedido: true,
        })),
        soloRemoto: !esEstacionImpresionLocalActiva(),
      }).catch(() => null);

      setBorradores((prev) => {
        const sig = { ...prev };
        delete sig[clave];
        return sig;
      });

      await onGuardadoRef.current();
      router.refresh();
      notificar(
        "ok",
        esReservaParaRecoger
          ? pagadoQr
            ? `Reserva para recoger (${horaLlegadaBo}) marcada como PAGADA POR QR.`
            : `Reserva para recoger (${horaLlegadaBo}) lista para cobrar en Para llevar.`
          : `Reserva enviada a comanda (${horaLlegadaBo}) para ${etiquetaGrupo}.`,
      );
      setVerPedido(false);
      onCerrar();
    } finally {
      setMandando(false);
      enviandoRef.current = false;
    }
  }

  if (!abierto) return null;

  const botonMandarTexto = mandando
    ? "Mandando…"
    : unidadesBorrador > 0
      ? `📤 Mandar reserva (${unidadesBorrador})`
      : "Añade productos";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-3">
      <div
        className={`relative flex w-full flex-col overflow-hidden rounded-t-3xl border border-sky-400/25 bg-stone-900 shadow-2xl sm:max-w-4xl sm:rounded-3xl ${
          pasoDatosAbierto ? "h-auto max-h-[90dvh]" : "h-[90dvh] sm:h-[82dvh]"
        }`}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-sky-400/15 text-sm font-black text-sky-300">
              {mesaPrincipal ? mesaPrincipal.numero : "🛍️"}
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-extrabold text-white">
                {etiquetaGrupo}
              </h3>
              <p className="truncate text-[10px] text-sky-300">
                Llega: {horaLlegadaBo || "--:--"}
                {esReservaParaRecoger
                  ? estadoPagoReserva === "ya_pagaron_qr"
                    ? " · Pagado QR"
                    : " · Cobrar en llevar"
                  : ""}
                {clienteReserva.trim() ? ` · ${clienteReserva.trim()}` : ""}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPasoDatosAbierto((v) => !v)}
              className="rounded-xl border border-sky-400/35 bg-sky-400/10 px-2.5 py-1.5 text-[11px] font-black text-sky-200"
            >
              {pasoDatosAbierto ? "Menú ↓" : "🕒 Hora / Datos"}
            </button>
            <button
              type="button"
              onClick={pedirCerrar}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10 text-xs font-bold text-white active:scale-90"
              aria-label="Cerrar"
            >
              ✕
            </button>
          </div>
        </div>

        {aviso && (
          <div className="pointer-events-none absolute inset-x-3 top-12 z-30 flex justify-center">
            <div
              role="status"
              className={`max-w-md rounded-xl border px-3 py-1.5 text-xs font-bold shadow-xl backdrop-blur ${
                aviso.tipo === "error"
                  ? "border-rose-400/40 bg-rose-950/95 text-rose-100"
                  : aviso.tipo === "alerta"
                    ? "border-amber-400/40 bg-amber-950/95 text-amber-100"
                    : "border-emerald-400/40 bg-emerald-950/95 text-emerald-100"
              }`}
            >
              {aviso.texto}
            </div>
          </div>
        )}

        {pasoDatosAbierto ? (
          <div className="space-y-3 overflow-y-auto overscroll-contain p-3.5 sm:p-5">
            <div className="space-y-3 rounded-2xl border border-sky-400/25 bg-stone-950 p-3.5">
              <div>
                <label className="mb-1 block text-xs font-bold text-stone-300">
                  Cliente / Quien llamó
                </label>
                <input
                  type="text"
                  value={clienteReserva}
                  onChange={(e) => setClienteReserva(e.target.value)}
                  placeholder="Ej. Familia Quispe / Celular"
                  className="h-10 w-full rounded-xl border border-white/10 bg-stone-900 px-3 text-xs text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-stone-300">
                  Nota de reserva
                </label>
                <input
                  type="text"
                  value={notaReserva}
                  onChange={(e) => setNotaReserva(e.target.value)}
                  placeholder="Ej. recogen en grupo / sin picante"
                  className="h-10 w-full rounded-xl border border-white/10 bg-stone-900 px-3 text-xs text-white"
                />
              </div>

              {esReservaParaRecoger && (
                <div className="space-y-2 border-t border-white/[0.06] pt-2.5">
                  <span className="block text-[11px] font-extrabold uppercase text-amber-300">
                    ¿Ya pagaron o vendrán a pagar?
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEstadoPagoReserva("vendran_a_pagar")}
                      className={`h-10 rounded-xl border text-xs font-black transition ${
                        estadoPagoReserva === "vendran_a_pagar"
                          ? "border-amber-400 bg-amber-400 text-stone-950"
                          : "border-white/10 bg-stone-900 text-stone-200"
                      }`}
                    >
                      ⏳ Vendrán a pagar
                    </button>
                    <button
                      type="button"
                      onClick={() => setEstadoPagoReserva("ya_pagaron_qr")}
                      className={`h-10 rounded-xl border text-xs font-black transition ${
                        estadoPagoReserva === "ya_pagaron_qr"
                          ? "border-emerald-400 bg-emerald-400 text-stone-950"
                          : "border-white/10 bg-stone-900 text-stone-200"
                      }`}
                    >
                      📱 Ya pagaron (QR)
                    </button>
                  </div>

                  {estadoPagoReserva === "ya_pagaron_qr" && (
                    <div className="flex items-center gap-3 rounded-xl border border-emerald-400/30 bg-emerald-950/25 p-2.5">
                      <img
                        src="/qr-cobro.png"
                        alt="QR de cobro"
                        className="h-16 w-16 shrink-0 rounded-lg bg-white object-contain p-1"
                      />
                      <div className="text-[11px] text-emerald-100">
                        <p className="font-black">
                          Total a cubrir por QR: {fmtBs(totalAcumulado)}
                        </p>
                        <p className="text-emerald-300/85">
                          Quedará registrada como pagada por QR al guardar.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2 border-t border-white/[0.06] pt-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase text-sky-300">
                    Llega / Recoge en:
                  </span>
                  <span className="text-xs font-black text-emerald-300">
                    {horaLlegadaBo || "--:--"}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {OPCIONES_LLEGADA.map((op) => (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() => aplicarAtajo(op)}
                      className={`h-10 rounded-xl border text-xs font-black transition ${
                        atajoActivo === op.id
                          ? "border-sky-400 bg-sky-400 text-stone-950"
                          : "border-white/10 bg-stone-900 text-stone-200"
                      }`}
                    >
                      {op.label}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-stone-400">
                    Hora exacta de llegada / recojo
                  </label>
                  <input
                    type="time"
                    value={horaLlegadaInput}
                    onChange={(e) => {
                      setAtajoActivo(null);
                      setHoraLlegadaInput(e.target.value);
                    }}
                    className="h-10 w-full rounded-xl border border-white/10 bg-stone-900 px-3 text-xs font-bold text-white"
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setPasoDatosAbierto(false)}
              className="h-11 w-full rounded-xl bg-gradient-to-r from-sky-400 to-cyan-500 text-xs font-black uppercase text-stone-950"
            >
              Listo · Ir al menú →
            </button>
          </div>
        ) : (
          <div className="relative flex min-h-0 flex-1">
            <CatalogoMenuPanel
              categorias={categorias}
              productos={productos}
              catFiltro={catFiltro}
              onChangeCatFiltro={setCatFiltro}
              busqueda={busqueda}
              onChangeBusqueda={setBusqueda}
              vista={vista}
              onCambiarVista={cambiarVista}
              cantidades={cantidades}
              borrador={borradorActual}
              onSumar={onSumar}
              onRestar={onRestar}
              onEnterBusqueda={enterEnBusqueda}
            />

            <aside
              className={`${
                verPedido ? "flex" : "hidden"
              } absolute inset-0 z-20 flex-col bg-stone-900 lg:static lg:z-auto lg:flex lg:w-[320px] lg:shrink-0 lg:border-l lg:border-white/[0.07]`}
            >
              <TicketComandaPanel
                esLlevar={esReservaParaRecoger}
                mostrarBloqueLlevar={false}
                codigoLlevar="RES"
                clienteLlevar={clienteReserva}
                onChangeClienteLlevar={setClienteReserva}
                mesaVinculadaId={mesaPrincipal?.id ?? ""}
                mesasDisponiblesParaVincular={[]}
                onChangeMesaVinculada={() => {}}
                pedidoActual={null}
                nombreMeseroOriginal={nombreOperador}
                ultimoEnvioHora={null}
                totalProductos={unidadesBorrador}
                lineas={lineas}
                porId={porId}
                emojiCategoria={emojiCategoria}
                urlMini={urlMini}
                procesandoIds={[]}
                onVolverMenu={() => setVerPedido(false)}
                onSumar={onSumar}
                onRestar={onRestar}
                onQuitarGuardado={async () => {}}
                totalAcumulado={totalAcumulado}
                botonMandarTexto={botonMandarTexto}
                mandarDeshabilitado={mandando || unidadesBorrador === 0}
                onMandar={mandarComandaReserva}
              />
            </aside>
          </div>
        )}

        {!pasoDatosAbierto && !verPedido && (
          <div
            className="flex shrink-0 gap-2 border-t border-white/[0.08] bg-stone-950/90 p-2 lg:hidden"
            style={{
              paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))",
            }}
          >
            <button
              type="button"
              onClick={() => setVerPedido(true)}
              className="flex h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-white/15 bg-stone-900 px-3.5 text-xs font-extrabold text-white active:scale-[0.98]"
            >
              <span className="truncate">
                🧾 {unidadesBorrador}{" "}
                {unidadesBorrador === 1 ? "producto" : "productos"}
              </span>
              <span className="tabular-nums text-emerald-300">
                {fmtBs(totalAcumulado)}
              </span>
            </button>
            <button
              type="button"
              disabled={mandando || unidadesBorrador === 0}
              onClick={mandarComandaReserva}
              className="h-11 shrink-0 rounded-xl bg-sky-400 px-4 text-xs font-black text-stone-950 shadow-lg shadow-sky-500/20 active:scale-[0.97] disabled:bg-stone-700 disabled:text-stone-400 disabled:shadow-none"
            >
              {mandando ? "…" : "📤 Mandar"}
            </button>
          </div>
        )}

        {confirmarSalida && (
          <div className="absolute inset-0 z-40 grid place-items-center bg-black/70 p-4">
            <div className="w-full max-w-xs space-y-2.5 rounded-2xl border border-amber-400/30 bg-stone-900 p-4 text-center">
              <p className="text-2xl">⚠️</p>
              <p className="text-sm font-extrabold text-white">
                Tienes {unidadesBorrador}{" "}
                {unidadesBorrador === 1 ? "producto" : "productos"} sin mandar
              </p>
              <p className="text-[11px] text-stone-400">
                Si sales ahora, se pierden.
              </p>
              <div className="grid gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmarSalida(false)}
                  className="h-10 rounded-xl bg-amber-400 text-xs font-black text-stone-950 active:scale-[0.98]"
                >
                  Seguir con el pedido
                </button>
                <button
                  type="button"
                  onClick={descartarYSalir}
                  className="h-10 rounded-xl border border-rose-400/40 bg-rose-500/10 text-xs font-bold text-rose-200 active:scale-[0.98]"
                >
                  Descartar y salir
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
