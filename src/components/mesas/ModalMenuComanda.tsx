"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { cobrarCuentaEnCaja } from "@/actions/caja.actions";
import {
  agregarItemAPedido,
  cambiarMesaPedido,
  eliminarItemPedido,
  marcarMesaOcupadaPorComanda,
  separarMesas,
  unirMesas,
} from "@/actions/ventas-mesas.actions";

/* ------------------------------------------------------------------ */
/*  Tipos (alineados para ventas, llevar y ticket sin romper nada)     */
/* ------------------------------------------------------------------ */

export type CategoriaComanda = {
  id: string;
  nombre: string;
  emoji?: string | null;
  label?: string | null;
};

export type GrupoPersonalizacionComanda = {
  titulo: string;
  tipo: "radio" | "checkbox";
  opciones: { nombre: string; precioExtra?: number }[];
};

export type ProductoComanda = {
  id: string;
  nombre: string;
  categoria: string;
  precio_base: number;
  imagen_url?: string | null;
  /** Ya no se usa: los extras son productos normales del menú. */
  personalizacion?: GrupoPersonalizacionComanda[] | null;
  stock_actual?: number | null;
  controlar_stock?: boolean | null;
  activo?: boolean | null;
};

export type ItemPedidoComanda = {
  id: string;
  pedido_id: string;
  nombre_item: string;
  cantidad: number;
  subtotal: number;
  notas_item?: string | null;
  created_at?: string | null;
};

export type PedidoComanda = {
  id: string;
  origen: string;
  estado: string;
  mesa_id?: string | null;
  mesero_id?: string | null;
  cliente_nombre?: string | null;
  notas?: string | null;
  total: number;
  created_at?: string;
  items: ItemPedidoComanda[];
};

export type MesaComandaActiva = {
  id: string;
  numero: number;
  nombre?: string | null;
  zona: string;
  estado: string;
  habilitada: boolean;
  mesero_actual_id?: string | null;
  unida_con_id?: string | null;
  capacidad?: number;
};

export type MeseroOpcion = {
  id: string;
  nombre: string;
};

/* ------------------------------------------------------------------ */
/*  Utilidades                                                         */
/* ------------------------------------------------------------------ */

type Aviso = { tipo: "ok" | "error" | "alerta"; texto: string };
type Borrador = Record<string, number>;
type Vista = "fotos" | "lista";

const EMPTY_ITEMS: ItemPedidoComanda[] = [];
const EMPTY_BORRADOR: Borrador = {};
const CLAVE_VISTA = "comanda-vista";

const MINIATURAS_SUPABASE = false;

function urlMini(url: string, ancho: number) {
  if (!MINIATURAS_SUPABASE) return url;
  const marca = "/storage/v1/object/public/";
  if (!url.includes(marca)) return url;
  return (
    url.replace(marca, "/storage/v1/render/image/public/") +
    `${url.includes("?") ? "&" : "?"}width=${ancho}&quality=60`
  );
}

const fmtBs = (n: number) => `Bs ${Number(n || 0).toFixed(2)}`;
const norm = (s: string) => s.trim().toLowerCase();

function formatHoraBO(iso: string | Date, incluirSegundos = false) {
  return new Intl.DateTimeFormat("es-BO", {
    timeZone: "America/La_Paz",
    hour: "2-digit",
    minute: "2-digit",
    ...(incluirSegundos ? { second: "2-digit" } : {}),
    hour12: true,
  }).format(new Date(iso));
}

type Linea = {
  key: string;
  nombre: string;
  cantidad: number;
  subtotal: number;
  nota?: string | null;
  item?: ItemPedidoComanda;
  prodId?: string;
  nuevo?: boolean;
  enviado?: boolean;
};

/* ------------------------------------------------------------------ */
/*  Tarjetas del menú (memo: tocar una no repinta las demás)            */
/* ------------------------------------------------------------------ */

type PropsTarjeta = {
  p: ProductoComanda;
  cantidad: number;
  nuevo: number;
  emoji: string;
  sinStock: boolean;
  onSumar: (id: string) => void;
  onRestar: (id: string) => void;
};

const TarjetaFoto = memo(function TarjetaFoto({
  p,
  cantidad,
  nuevo,
  emoji,
  sinStock,
  onSumar,
  onRestar,
}: PropsTarjeta) {
  return (
    <div className="relative [contain-intrinsic-size:auto_150px] [content-visibility:auto]">
      <button
        type="button"
        disabled={sinStock}
        onClick={() => onSumar(p.id)}
        className={`block w-full overflow-hidden rounded-xl border text-left transition active:scale-[0.96] ${
          cantidad > 0
            ? "border-amber-400/70 bg-amber-400/[0.07]"
            : "border-white/10 bg-stone-950"
        } ${sinStock ? "cursor-not-allowed opacity-50" : ""}`}
      >
        <div className="relative aspect-[5/4] w-full overflow-hidden bg-stone-800">
          {p.imagen_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={urlMini(p.imagen_url, 240)}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="grid h-full w-full place-items-center bg-gradient-to-br from-stone-800 to-stone-900 text-3xl">
              {emoji}
            </div>
          )}
          {cantidad > 0 && (
            <span className="absolute right-1 top-1 grid h-6 min-w-6 place-items-center rounded-full bg-amber-400 px-1 text-xs font-black tabular-nums text-stone-950 shadow">
              {cantidad}
            </span>
          )}
          {sinStock && (
            <span className="absolute inset-x-0 bottom-0 bg-rose-600/90 py-px text-center text-[10px] font-extrabold uppercase text-white">
              Agotado
            </span>
          )}
        </div>
        <div className="px-1.5 pb-1.5 pt-1">
          <p className="line-clamp-2 min-h-8 text-[12px] font-bold leading-4 text-white">
            {p.nombre}
          </p>
          <p className="text-[13px] font-extrabold tabular-nums text-amber-300">
            {fmtBs(Number(p.precio_base))}
          </p>
        </div>
      </button>

      {nuevo > 0 && (
        <button
          type="button"
          aria-label={`Quitar uno de ${p.nombre}`}
          onClick={() => onRestar(p.id)}
          className="absolute left-1 top-1 grid h-8 w-8 place-items-center rounded-full bg-stone-950/85 text-lg font-black text-white shadow backdrop-blur active:scale-90"
        >
          −
        </button>
      )}
    </div>
  );
});

const FilaLista = memo(function FilaLista({
  p,
  cantidad,
  nuevo,
  emoji,
  sinStock,
  onSumar,
  onRestar,
}: PropsTarjeta) {
  return (
    <div
      className={`flex items-center gap-2 rounded-xl border px-1.5 py-1 [contain-intrinsic-size:auto_58px] [content-visibility:auto] ${
        cantidad > 0
          ? "border-amber-400/60 bg-amber-400/[0.07]"
          : "border-white/10 bg-stone-950"
      } ${sinStock ? "opacity-50" : ""}`}
    >
      <button
        type="button"
        disabled={sinStock}
        onClick={() => onSumar(p.id)}
        className="flex min-w-0 flex-1 items-center gap-2 text-left active:opacity-70"
      >
        <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-stone-800 text-xl">
          {p.imagen_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={urlMini(p.imagen_url, 120)}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              className="h-full w-full object-cover"
            />
          ) : (
            emoji
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 block text-[13px] font-bold leading-4 text-white">
            {p.nombre}
          </span>
          <span className="block text-[13px] font-extrabold tabular-nums text-amber-300">
            {sinStock ? "Agotado" : fmtBs(Number(p.precio_base))}
          </span>
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-1">
        {nuevo > 0 && (
          <button
            type="button"
            aria-label={`Quitar uno de ${p.nombre}`}
            onClick={() => onRestar(p.id)}
            className="grid h-10 w-10 place-items-center rounded-lg bg-white/10 text-lg font-black text-white active:scale-90"
          >
            −
          </button>
        )}
        {cantidad > 0 && (
          <span className="w-6 text-center text-sm font-black tabular-nums text-amber-300">
            {cantidad}
          </span>
        )}
        <button
          type="button"
          disabled={sinStock}
          aria-label={`Añadir ${p.nombre}`}
          onClick={() => onSumar(p.id)}
          className="grid h-10 w-10 place-items-center rounded-lg bg-amber-400 text-lg font-black text-stone-950 active:scale-90 disabled:opacity-30"
        >
          +
        </button>
      </div>
    </div>
  );
});

/* ------------------------------------------------------------------ */
/*  Modal                                                              */
/* ------------------------------------------------------------------ */

export function ModalMenuComanda({
  abierto,
  onCerrar,
  mesaActiva,
  todasLasMesas = [],
  meseros = [],
  esLlevar = false,
  categorias,
  productos,
  pedidos,
  onPedidoActualizado,
  onNotificar,
}: {
  abierto: boolean;
  onCerrar: () => void;
  mesaActiva: MesaComandaActiva | null;
  todasLasMesas?: MesaComandaActiva[];
  meseros?: MeseroOpcion[];
  esLlevar?: boolean;
  categorias: CategoriaComanda[];
  productos: ProductoComanda[];
  pedidos: PedidoComanda[];
  onPedidoActualizado?: () => Promise<void> | void;
  onNotificar?: (msg: Aviso) => void;
}) {
  const router = useRouter();

  const [catFiltro, setCatFiltro] = useState("Todas");
  const [busqueda, setBusqueda] = useState("");
  const [vista, setVista] = useState<Vista>("fotos");
  const [clienteLlevar, setClienteLlevar] = useState("");
  const [pedidoLlevarId, setPedidoLlevarId] = useState<string | null>(null);
  const [metodoPagoLlevar, setMetodoPagoLlevar] = useState<
    "efectivo" | "qr" | "mixto"
  >("efectivo");
  const [mixtoEfectivoLlevar, setMixtoEfectivoLlevar] = useState("");
  const [mixtoQrLlevar, setMixtoQrLlevar] = useState("");
  const [cantidadesComandadas, setCantidadesComandadas] = useState<
    Record<string, number>
  >({});
  const [idsInicialesBD, setIdsInicialesBD] = useState<Set<string>>(
    () => new Set(),
  );
  const [comandaBloqueada, setComandaBloqueada] = useState(false);
  const [extraParaLlevarEnMesa, setExtraParaLlevarEnMesa] = useState(false);
  const [mesaVinculadaId, setMesaVinculadaId] = useState("");
  const [verPedido, setVerPedido] = useState(false);
  const [mesaParaUnirId, setMesaParaUnirId] = useState("");
  const [nuevaMesaDestinoId, setNuevaMesaDestinoId] = useState("");
  const [motivoCambioMesa, setMotivoCambioMesa] = useState("");
  const [confirmarSalida, setConfirmarSalida] = useState(false);

  const [borradores, setBorradores] = useState<Record<string, Borrador>>({});
  const [enviados, setEnviados] = useState<Set<string>>(() => new Set());
  const [ultimoEnvioHora, setUltimoEnvioHora] = useState<string | null>(null);
  const [mandando, setMandando] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const [procesandoIds, setProcesandoIds] = useState<string[]>([]);
  const [aviso, setAviso] = useState<Aviso | null>(null);

  const marcadoRef = useRef<Set<string>>(new Set());
  const onNotificarRef = useRef(onNotificar);
  const onActualizadoRef = useRef(onPedidoActualizado);
  const enviandoRef = useRef(false);
  onNotificarRef.current = onNotificar;
  onActualizadoRef.current = onPedidoActualizado;

  /* ---------- datos derivados ---------- */

  const mesaCabeza = mesaActiva?.unida_con_id
    ? (todasLasMesas.find((m) => m.id === mesaActiva.unida_con_id) ??
      mesaActiva)
    : mesaActiva;

  const mesasUnidasACabeza = mesaCabeza
    ? todasLasMesas.filter((m) => m.unida_con_id === mesaCabeza.id)
    : [];

  const idsDelGrupoActual = useMemo(() => {
    const setIds = new Set<string>();
    if (mesaCabeza) setIds.add(mesaCabeza.id);
    for (const m of mesasUnidasACabeza) setIds.add(m.id);
    return setIds;
  }, [mesaCabeza, mesasUnidasACabeza]);

  const mesasDisponiblesParaUnir = todasLasMesas.filter(
    (m) =>
      mesaCabeza &&
      m.id !== mesaCabeza.id &&
      m.habilitada &&
      m.estado === "disponible" &&
      !m.unida_con_id,
  );

  const mesasDisponiblesParaCambiar = todasLasMesas.filter(
    (m) =>
      mesaCabeza &&
      !idsDelGrupoActual.has(m.id) &&
      m.habilitada &&
      m.estado === "disponible" &&
      !m.unida_con_id,
  );

  const pedidoActual: PedidoComanda | null = esLlevar
    ? (pedidos.find((p) => p.id === pedidoLlevarId) ?? null)
    : mesaCabeza
      ? (pedidos.find(
          (p) =>
            p.mesa_id === mesaCabeza.id &&
            ["abierto", "en_cocina", "por_cobrar"].includes(p.estado),
        ) ?? null)
      : null;

  const itemsMostrados = pedidoActual?.items ?? EMPTY_ITEMS;

  const meseroActivoId =
    pedidoActual?.mesero_id || mesaCabeza?.mesero_actual_id || "";
  const nombreMeseroActual =
    meseros.find((ms) => ms.id === meseroActivoId)?.nombre ||
    (pedidoActual ? "Mesero asignado" : "Se asigna al mandar");

  const clave = esLlevar ? "llevar" : (mesaCabeza?.id ?? "sin-mesa");
  const borrador = borradores[clave] ?? EMPTY_BORRADOR;

  const productosActivos = useMemo(
    () => productos.filter((p) => p.activo !== false),
    [productos],
  );
  const porId = useMemo(
    () => new Map(productos.map((p) => [p.id, p])),
    [productos],
  );
  const porNombre = useMemo(
    () => new Map(productos.map((p) => [norm(p.nombre), p])),
    [productos],
  );
  const emojiCategoria = useMemo(() => {
    const m = new Map<string, string>();
    categorias.forEach((c) => m.set(c.nombre, c.emoji || "🍽️"));
    return m;
  }, [categorias]);

  const enPedidoPorNombre = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of itemsMostrados) {
      const k = norm(it.nombre_item);
      m.set(k, (m.get(k) || 0) + Number(it.cantidad || 0));
    }
    return m;
  }, [itemsMostrados]);

  const cantidades = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of productosActivos) {
      const n =
        (enPedidoPorNombre.get(norm(p.nombre)) || 0) + (borrador[p.id] || 0);
      if (n > 0) m.set(p.id, n);
    }
    return m;
  }, [productosActivos, enPedidoPorNombre, borrador]);

  const lineas = useMemo<Linea[]>(() => {
    const guardadas: Linea[] = itemsMostrados.map((it) => ({
      key: it.id,
      nombre: it.nombre_item,
      cantidad: Number(it.cantidad || 1),
      subtotal: Number(it.subtotal || 0),
      nota: it.notas_item,
      item: it,
      prodId: porNombre.get(norm(it.nombre_item))?.id,
      enviado: enviados.has(it.id),
    }));
    const nuevas: Linea[] = [];
    for (const [id, n] of Object.entries(borrador)) {
      const prod = porId.get(id);
      if (!prod || n <= 0) continue;
      nuevas.push({
        key: `n:${id}`,
        nombre: prod.nombre,
        cantidad: n,
        subtotal: Number(prod.precio_base || 0) * n,
        nota: extraParaLlevarEnMesa ? "PARA LLEVAR" : null,
        prodId: id,
        nuevo: true,
      });
    }
    return [...guardadas, ...nuevas];
  }, [
    itemsMostrados,
    borrador,
    porId,
    porNombre,
    enviados,
    extraParaLlevarEnMesa,
  ]);

  const totalProductos = lineas.reduce((s, l) => s + l.cantidad, 0);
  const unidadesBorrador = Object.values(borrador).reduce((s, n) => s + n, 0);
  const unidadesGuardadasSinEnviar = itemsMostrados
    .filter((it) => !enviados.has(it.id))
    .reduce((s, it) => s + Number(it.cantidad || 1), 0);
  const porMandar = unidadesBorrador + unidadesGuardadasSinEnviar;

  const totalGuardado = useMemo(
    () =>
      Number(
        itemsMostrados
          .reduce((s, it) => s + Number(it.subtotal || 0), 0)
          .toFixed(2),
      ),
    [itemsMostrados],
  );

  const totalBorrador = useMemo(() => {
    let suma = 0;
    for (const [id, cant] of Object.entries(borrador)) {
      if (cant <= 0) continue;
      const prod = porId.get(id);
      if (prod) {
        suma += Number(prod.precio_base || 0) * cant;
      }
    }
    return Number(suma.toFixed(2));
  }, [borrador, porId]);

  const totalAcumulado = Number((totalGuardado + totalBorrador).toFixed(2));

  const etiquetaGrupo =
    mesaCabeza && mesasUnidasACabeza.length > 0
      ? [mesaCabeza, ...mesasUnidasACabeza]
          .map((m) => m.nombre || `Mesa ${m.numero}`)
          .join(" + ")
      : mesaCabeza
        ? mesaCabeza.nombre || `Mesa ${mesaCabeza.numero}`
        : "";

  const productosVisibles = useMemo(() => {
    const q = norm(busqueda);
    return productosActivos.filter((p) => {
      const okCat = catFiltro === "Todas" || p.categoria === catFiltro;
      return okCat && (!q || p.nombre.toLowerCase().includes(q));
    });
  }, [productosActivos, catFiltro, busqueda]);

  const ctx = useRef({
    esLlevar,
    extraParaLlevarEnMesa,
    clave,
    mesaCabeza,
    pedidoActual,
    clienteLlevar,
    itemsMostrados,
    enviados,
    nombreMeseroActual,
  });
  ctx.current = {
    esLlevar,
    extraParaLlevarEnMesa,
    clave,
    mesaCabeza,
    pedidoActual,
    clienteLlevar,
    itemsMostrados,
    enviados,
    nombreMeseroActual,
  };

  /* ---------- avisos ---------- */

  const notificar = useCallback((tipo: Aviso["tipo"], texto: string) => {
    setAviso({ tipo, texto });
    onNotificarRef.current?.({ tipo, texto });
  }, []);

  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(
      () => setAviso(null),
      aviso.tipo === "error" ? 6000 : 3200,
    );
    return () => clearTimeout(t);
  }, [aviso]);

  /* ---------- efectos ---------- */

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
    setEnviados(new Set());
    marcadoRef.current = new Set();
    setUltimoEnvioHora(null);
    setPedidoLlevarId(null);
    setMesaParaUnirId("");
    setNuevaMesaDestinoId("");
    setMotivoCambioMesa("");
    setBusqueda("");
    setCatFiltro("Todas");
    setVerPedido(false);
    setConfirmarSalida(false);
    setClienteLlevar("");
    setExtraParaLlevarEnMesa(false);
    setAviso(null);
  }, [mesaActiva?.id, esLlevar]);

  useEffect(() => {
    if (!abierto) {
      setVerPedido(false);
      setConfirmarSalida(false);
      setAviso(null);
      enviandoRef.current = false;
      return;
    }

    setBusqueda("");
    setCatFiltro("Todas");
    setConfirmarSalida(false);
    setComandaBloqueada(false);
    setUltimoEnvioHora(null);
    setAviso(null);
    enviandoRef.current = false;

    if (esLlevar) {
      setPedidoLlevarId(null);
      setClienteLlevar("");
      setMetodoPagoLlevar("efectivo");
      setMixtoEfectivoLlevar("");
      setMixtoQrLlevar("");
      setCantidadesComandadas({});
      setIdsInicialesBD(new Set());
      setBorradores((prev) => {
        const sig = { ...prev };
        delete sig["llevar"];
        return sig;
      });
    } else {
      setExtraParaLlevarEnMesa(false);
      setClienteLlevar("");
      setMesaVinculadaId(mesaActiva?.id ?? "");
    }
  }, [abierto, esLlevar, mesaActiva?.id]);

  useEffect(() => {
    if (!pedidoActual || pedidoActual.estado !== "en_cocina") return;
    if (marcadoRef.current.has(pedidoActual.id)) return;
    marcadoRef.current.add(pedidoActual.id);
    const ids = pedidoActual.items.map((i) => i.id);
    setEnviados((prev) => new Set([...prev, ...ids]));
  }, [pedidoActual]);

  const hayBorradores = Object.values(borradores).some(
    (b) => Object.keys(b).length > 0,
  );
  useEffect(() => {
    if (!hayBorradores) return;
    const f = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [hayBorradores]);

  /* ---------- acciones del borrador ---------- */

  function sumar(id: string) {
    const prod = porId.get(id);
    if (!prod) return;
    if (!esLlevar && !mesaCabeza) return;

    if (prod.controlar_stock) {
      const ya =
        (enPedidoPorNombre.get(norm(prod.nombre)) || 0) + (borrador[id] || 0);
      if (ya >= Number(prod.stock_actual ?? 0)) {
        notificar(
          "alerta",
          Number(prod.stock_actual ?? 0) <= 0
            ? `"${prod.nombre}" está agotado.`
            : `Solo quedan ${Number(prod.stock_actual)} de "${prod.nombre}".`,
        );
        return;
      }
    }

    setComandaBloqueada(false);
    const k = clave;
    setBorradores((prev) => {
      const actual = prev[k] ?? {};
      return { ...prev, [k]: { ...actual, [id]: (actual[id] || 0) + 1 } };
    });
    try {
      navigator.vibrate?.(8);
    } catch {
      /* sin vibración */
    }
  }

  function restar(id: string) {
    const k = clave;
    setBorradores((prev) => {
      const actual = prev[k];
      if (!actual || !actual[id]) return prev;
      const sig = { ...actual };
      if (sig[id] > 1) sig[id] -= 1;
      else delete sig[id];
      return { ...prev, [k]: sig };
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

  /* ---------- acciones con servidor ---------- */

  async function quitarLineaGuardada(it: ItemPedidoComanda) {
    if (procesandoIds.includes(it.id)) return;
    setProcesandoIds((p) => [...p, it.id]);
    try {
      const res = await eliminarItemPedido(it.id);
      if (res?.error) {
        notificar("error", res.error);
        return;
      }
      await onActualizadoRef.current?.();
      router.refresh();
    } finally {
      setProcesandoIds((p) => p.filter((x) => x !== it.id));
    }
  }

  async function mandarComanda() {
    if (enviandoRef.current || mandando || comandaBloqueada || porMandar === 0)
      return;

    const quienRecibe = clienteLlevar.trim();
    if (esLlevar && !quienRecibe) {
      notificar(
        "alerta",
        "Escribe el nombre de quién recibe el pedido para llevar.",
      );
      return;
    }

    const totalActualPedido = Number(totalAcumulado || 0);
    const efMixto = Number(Number(mixtoEfectivoLlevar || 0).toFixed(2));
    const qrMixto = Number(Number(mixtoQrLlevar || 0).toFixed(2));

    if (esLlevar && metodoPagoLlevar === "mixto") {
      if (
        efMixto + qrMixto <= 0 ||
        Math.abs(efMixto + qrMixto - totalActualPedido) > 0.009
      ) {
        notificar(
          "error",
          `El pago mixto (Efectivo + QR) debe sumar Bs ${totalActualPedido.toFixed(2)}.`,
        );
        return;
      }
    }

    enviandoRef.current = true;
    setMandando(true);
    setAviso(null);

    const claveEnvio = clave;
    const lote = Object.entries(borrador);
    const llevar = esLlevar;
    const extraLlevar = !esLlevar && extraParaLlevarEnMesa;
    const mesaId = mesaCabeza?.id ?? null;
    const cliente = quienRecibe || null;

    const notaItemLlevarMesa = extraLlevar
      ? `[PARA LLEVAR]${cliente ? ` Recibe: ${cliente}` : ""}`
      : null;

    try {
      const guardados: Borrador = {};
      const fallos: string[] = [];
      let pedidoId = pedidoActual?.id ?? null;

      const alta = async (prodId: string, cant: number, pid: string | null) => {
        try {
          const res = await agregarItemAPedido({
            pedidoId: pid,
            mesaId: llevar ? null : mesaId,
            clienteNombre: llevar ? cliente || "Cliente Llevar" : null,
            menuItemId: prodId,
            cantidad: cant,
            personalizaciones: [],
            notasItem: notaItemLlevarMesa,
            marcarOcupadaAlMandar: false,
          });
          if (res?.error) {
            fallos.push(
              `${porId.get(prodId)?.nombre ?? "Producto"}: ${res.error}`,
            );
            return null;
          }
          guardados[prodId] = cant;
          return res?.pedidoId ?? pid;
        } catch {
          fallos.push(
            `${porId.get(prodId)?.nombre ?? "Producto"}: sin conexión`,
          );
          return null;
        }
      };

      let i = 0;
      while (i < lote.length && !pedidoId) {
        const r = await alta(lote[i][0], lote[i][1], null);
        if (r) {
          pedidoId = r;
          if (llevar) setPedidoLlevarId(r);
        }
        i++;
      }
      if (i < lote.length) {
        await Promise.all(
          lote.slice(i).map(([prodId, cant]) => alta(prodId, cant, pedidoId)),
        );
      }

      if (Object.keys(guardados).length > 0) {
        setBorradores((prev) => {
          const actual = { ...(prev[claveEnvio] ?? {}) };
          for (const [id, n] of Object.entries(guardados)) {
            const resto = (actual[id] || 0) - n;
            if (resto > 0) actual[id] = resto;
            else delete actual[id];
          }
          return { ...prev, [claveEnvio]: actual };
        });
      }
      if (fallos.length > 0) notificar("error", fallos.join(" · "));
      if (
        Object.keys(guardados).length === 0 &&
        unidadesGuardadasSinEnviar === 0
      ) {
        return;
      }

      const tareas: Promise<unknown>[] = [
        Promise.resolve(onActualizadoRef.current?.()).then(() => {
          router.refresh();
        }),
      ];
      if (!llevar && mesaId && mesaCabeza?.estado !== "ocupada") {
        tareas.push(
          marcarMesaOcupadaPorComanda(mesaId).then((r) => {
            if (r?.error) fallos.push(r.error);
          }),
        );
      }
      await Promise.all(tareas);
      await new Promise((r) => setTimeout(r, 120));

      const c = ctx.current;
      const pidFinal = c.pedidoActual?.id ?? pedidoId;
      const nuevos = c.itemsMostrados.filter((it) => !c.enviados.has(it.id));
      if (nuevos.length === 0) {
        notificar("alerta", "Se guardó, pero no aparece en el pedido. Revisa.");
        return;
      }

      const mesaEtiqueta =
        c.mesaCabeza?.nombre || `Mesa ${c.mesaCabeza?.numero ?? ""}`;

      const destino = llevar
        ? `[PARA LLEVAR] ${cliente || "Para llevar"}`
        : extraLlevar
          ? `[PARA LLEVAR] · ${mesaEtiqueta}${cliente ? ` · Recibe: ${cliente}` : ""}`
          : mesaEtiqueta;

      let impresionOk = false;
      try {
        const resp = await fetch("/api/imprimir/cocina", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pedidoId: pidFinal,
            mesaId: c.mesaCabeza?.id ?? null,
            mesero: c.nombreMeseroActual,
            destino,
            esLlevar: llevar || extraLlevar,
            items: nuevos.map((it) => ({
              id: it.id,
              nombre: it.nombre_item,
              cantidad: it.cantidad,
              notas: it.notas_item || notaItemLlevarMesa,
            })),
          }),
        });
        impresionOk = resp.ok;
        if (resp.ok) {
          const tipo = resp.headers.get("content-type") || "";
          if (tipo.includes("application/pdf")) {
            const blob = await resp.blob();
            window.open(
              URL.createObjectURL(blob),
              "_blank",
              "noopener,noreferrer",
            );
          }
        }
      } catch {
        impresionOk = false;
      }

      if (llevar && pidFinal) {
        const partesMixtasEnvio: {
          metodo: "efectivo" | "qr";
          monto: number;
        }[] = [];
        if (metodoPagoLlevar === "mixto") {
          if (efMixto > 0) {
            partesMixtasEnvio.push({ metodo: "efectivo", monto: efMixto });
          }
          if (qrMixto > 0) {
            partesMixtasEnvio.push({ metodo: "qr", monto: qrMixto });
          }
        }

        const resCobro = await cobrarCuentaEnCaja({
          pedidoId: pidFinal,
          metodo: metodoPagoLlevar,
          partesMixtas:
            metodoPagoLlevar === "mixto" ? partesMixtasEnvio : undefined,
          propina: 0,
        });

        if (resCobro?.error) {
          notificar("error", resCobro.error);
          return;
        }
      }

      const hora = formatHoraBO(new Date(), true);
      setUltimoEnvioHora(hora);
      setComandaBloqueada(true);
      if (extraLlevar) {
        setExtraParaLlevarEnMesa(false);
        setClienteLlevar("");
      }

      const actualizadas: Record<string, number> = { ...cantidadesComandadas };
      for (const it of c.itemsMostrados) {
        actualizadas[it.id] = Number(it.cantidad || 1);
      }
      setCantidadesComandadas(actualizadas);
      setIdsInicialesBD(new Set(c.itemsMostrados.map((it) => it.id)));

      if (pidFinal) marcadoRef.current.add(pidFinal);
      setEnviados((prev) => new Set([...prev, ...nuevos.map((x) => x.id)]));

      const unidades = nuevos.reduce((s, x) => s + Number(x.cantidad || 1), 0);
      notificar(
        impresionOk ? "ok" : "alerta",
        impresionOk
          ? `Comanda ${extraLlevar ? "PARA LLEVAR " : ""}enviada ${hora} · ${unidades} ${unidades === 1 ? "producto" : "productos"} a cocina.`
          : `Comanda enviada ${hora}. No se pudo imprimir: revisa /api/imprimir/cocina.`,
      );
    } finally {
      setMandando(false);
      enviandoRef.current = false;
    }
  }

  async function cambiarMesa() {
    if (!mesaCabeza || !nuevaMesaDestinoId || trabajando) return;
    if (!pedidoActual) {
      notificar(
        "alerta",
        "La mesa aún no tiene un pedido abierto para cambiar de mesa.",
      );
      return;
    }

    setTrabajando(true);
    try {
      const res = await cambiarMesaPedido(
        pedidoActual.id,
        nuevaMesaDestinoId,
        motivoCambioMesa.trim() || null,
      );
      if (res?.error) {
        notificar("error", res.error);
        return;
      }

      const claveOrigen = mesaCabeza.id;
      if (borradores[claveOrigen]) {
        setBorradores((prev) => {
          const sig = { ...prev };
          const movido = sig[claveOrigen];
          delete sig[claveOrigen];
          if (movido && Object.keys(movido).length > 0) {
            sig[nuevaMesaDestinoId] = {
              ...(sig[nuevaMesaDestinoId] ?? {}),
              ...movido,
            };
          }
          return sig;
        });
      }

      setNuevaMesaDestinoId("");
      setMotivoCambioMesa("");
      notificar(
        "ok",
        `Pedido movido de ${res?.etiquetaOrigen || "mesa anterior"} a ${res?.etiquetaDestino || "nueva mesa"}.`,
      );
      await onActualizadoRef.current?.();
      router.refresh();
      onCerrar();
    } finally {
      setTrabajando(false);
    }
  }

  async function unir() {
    if (!mesaCabeza || !mesaParaUnirId || trabajando) return;
    setTrabajando(true);
    try {
      const res = await unirMesas(mesaCabeza.id, mesaParaUnirId);
      if (res?.error) {
        notificar("error", res.error);
        return;
      }
      setMesaParaUnirId("");
      notificar("ok", "Mesa unida al grupo.");
      await onActualizadoRef.current?.();
      router.refresh();
    } finally {
      setTrabajando(false);
    }
  }

  async function separar() {
    if (!mesaCabeza || trabajando) return;
    setTrabajando(true);
    try {
      const res = await separarMesas(mesaCabeza.id);
      if (res?.error) {
        notificar("error", res.error);
        return;
      }
      notificar("ok", "Mesas separadas.");
      await onActualizadoRef.current?.();
      router.refresh();
    } finally {
      setTrabajando(false);
    }
  }

  function enterEnBusqueda() {
    const primero = productosVisibles[0];
    if (!primero) return;
    if (
      Boolean(primero.controlar_stock) &&
      Number(primero.stock_actual ?? 0) <= 0
    ) {
      return;
    }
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

  if (!abierto) return null;

  /* ---------- pedazos de pantalla ---------- */

  const botonMandarTexto = mandando
    ? "Mandando…"
    : porMandar > 0
      ? extraParaLlevarEnMesa
        ? `🛍️ Mandar ${porMandar} para llevar`
        : `📤 Mandar ${porMandar} ${porMandar === 1 ? "producto" : "productos"}`
      : ultimoEnvioHora
        ? `✓ Enviada ${ultimoEnvioHora}`
        : "Añade productos";

  const mandarDeshabilitado = mandando || porMandar === 0;

  const ticket = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-white/[0.07] px-3 py-2.5">
        <button
          type="button"
          onClick={() => setVerPedido(false)}
          className="flex h-10 items-center gap-1 rounded-xl bg-white/10 px-3 text-xs font-extrabold text-white active:scale-95 lg:hidden"
        >
          ← Menú
        </button>
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-extrabold text-white">Pedido</h4>
          <p className="truncate text-[11px] text-stone-400">
            {nombreMeseroActual}
            {pedidoActual?.notas?.includes("[RELEVO") ? " · Con relevo" : ""}
            {ultimoEnvioHora ? ` · enviado ${ultimoEnvioHora}` : ""}
          </p>
        </div>
        <span className="rounded-full bg-amber-400/15 px-2.5 py-1 text-[11px] font-bold tabular-nums text-amber-300">
          {totalProductos} {totalProductos === 1 ? "producto" : "productos"}
        </span>
      </div>

      {!esLlevar && mesaCabeza && (
        <div className="space-y-2 border-b border-white/[0.07] px-3 py-2 text-xs">
          {extraParaLlevarEnMesa && (
            <div className="space-y-1.5 rounded-xl border border-amber-400/40 bg-amber-400/10 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-extrabold text-amber-200">
                  🛍️ Extra para llevar en {etiquetaGrupo}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setExtraParaLlevarEnMesa(false);
                    setClienteLlevar("");
                  }}
                  className="text-[11px] font-bold text-stone-300 underline"
                >
                  Quitar modo
                </button>
              </div>
              <input
                value={clienteLlevar}
                onChange={(e) => setClienteLlevar(e.target.value)}
                placeholder="Quién recibe en la mesa (opcional)"
                className="w-full rounded-lg border border-white/10 bg-stone-950 px-2.5 py-1.5 text-xs text-white placeholder:text-stone-500 focus:border-amber-400/60 focus:outline-none"
              />
            </div>
          )}

          {pedidoActual && (
            <details className="rounded-xl border border-white/10 bg-stone-950/60 px-2.5 py-1.5">
              <summary className="cursor-pointer select-none font-bold text-amber-200">
                🔄 Cambiar de mesa
              </summary>
              <div className="mt-2 space-y-1.5 pb-1">
                {mesasDisponiblesParaCambiar.length === 0 ? (
                  <p className="text-[11px] text-stone-400">
                    No hay otras mesas libres habilitadas ahora.
                  </p>
                ) : (
                  <>
                    <select
                      value={nuevaMesaDestinoId}
                      onChange={(e) => setNuevaMesaDestinoId(e.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-stone-900 px-2 py-2 text-xs text-white"
                    >
                      <option value="">Elegir mesa libre destino…</option>
                      {mesasDisponiblesParaCambiar.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.nombre || `Mesa ${m.numero}`} ({m.zona})
                        </option>
                      ))}
                    </select>
                    <input
                      value={motivoCambioMesa}
                      onChange={(e) => setMotivoCambioMesa(e.target.value)}
                      placeholder="Motivo (opcional, ej. junto a ventana)"
                      className="w-full rounded-lg border border-white/10 bg-stone-900 px-2.5 py-1.5 text-xs text-white placeholder:text-stone-500"
                    />
                    <button
                      type="button"
                      disabled={trabajando || !nuevaMesaDestinoId}
                      onClick={cambiarMesa}
                      className="w-full rounded-lg bg-amber-400 px-3 py-2 text-xs font-black text-stone-950 disabled:opacity-40"
                    >
                      {trabajando ? "Moviendo…" : "Confirmar cambio de mesa"}
                    </button>
                  </>
                )}
              </div>
            </details>
          )}

          <details className="rounded-xl border border-white/10 bg-stone-950/60 px-2.5 py-1.5">
            <summary className="cursor-pointer select-none font-bold text-stone-300">
              🔗 Mesas del grupo ({1 + mesasUnidasACabeza.length})
            </summary>
            <div className="mt-2 space-y-2 pb-1">
              {mesasUnidasACabeza.length > 0 && (
                <button
                  type="button"
                  disabled={trabajando}
                  onClick={separar}
                  className="w-full rounded-lg bg-amber-400/20 px-2 py-2 text-[11px] font-bold text-amber-200 disabled:opacity-50"
                >
                  Separar mesas
                </button>
              )}
              {mesasDisponiblesParaUnir.length > 0 && (
                <div className="flex gap-1.5">
                  <select
                    value={mesaParaUnirId}
                    onChange={(e) => setMesaParaUnirId(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-stone-900 px-2 py-2 text-xs text-white"
                  >
                    <option value="">+ Sumar mesa libre…</option>
                    {mesasDisponiblesParaUnir.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nombre || `Mesa ${m.numero}`} ({m.zona})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={trabajando || !mesaParaUnirId}
                    onClick={unir}
                    className="shrink-0 rounded-lg bg-amber-400 px-3 text-xs font-black text-stone-950 disabled:opacity-40"
                  >
                    Unir
                  </button>
                </div>
              )}
            </div>
          </details>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {esLlevar && !pedidoActual && (
          <input
            value={clienteLlevar}
            onChange={(e) => setClienteLlevar(e.target.value)}
            placeholder="Nombre del cliente (opcional)"
            className="mb-2 w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-3 text-base text-white placeholder:text-stone-500 focus:border-amber-400/60 focus:outline-none sm:text-sm"
          />
        )}

        {lineas.length === 0 ? (
          <div className="grid place-items-center rounded-2xl border border-dashed border-white/10 px-4 py-10 text-center">
            <span className="text-3xl">👆</span>
            <p className="mt-2 text-sm font-bold text-stone-200">
              Toca un producto para añadirlo
            </p>
            <p className="mt-0.5 text-xs text-stone-500">
              Cada toque suma uno. Se guarda al mandar.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {lineas.map((l) => {
              const prod = l.prodId ? porId.get(l.prodId) : undefined;
              const ocupado = l.item
                ? procesandoIds.includes(l.item.id)
                : false;
              return (
                <li
                  key={l.key}
                  className={`flex items-center gap-2.5 py-2 ${
                    ocupado ? "opacity-50" : ""
                  }`}
                >
                  <div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-stone-800 text-lg">
                    {prod?.imagen_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={urlMini(prod.imagen_url, 120)}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      (prod && emojiCategoria.get(prod.categoria)) || "🍽️"
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-bold text-white">
                      {l.nombre}
                    </p>
                    <p className="flex items-center gap-1.5 text-[11px] tabular-nums text-stone-400">
                      {fmtBs(l.subtotal)}
                      {l.enviado && (
                        <span className="font-bold text-emerald-300">
                          ✓ enviado
                        </span>
                      )}
                      {l.nuevo && (
                        <span className="rounded bg-amber-400/20 px-1 font-bold text-amber-300">
                          nuevo
                        </span>
                      )}
                    </p>
                    {l.nota && (
                      <p className="truncate text-[11px] text-amber-300/80">
                        {l.nota}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {l.nuevo ? (
                      <button
                        type="button"
                        aria-label="Menos"
                        onClick={() => l.prodId && restar(l.prodId)}
                        className="grid h-9 w-9 place-items-center rounded-lg bg-white/10 text-lg font-black text-white active:scale-90"
                      >
                        {l.cantidad <= 1 ? "🗑" : "−"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={ocupado}
                        aria-label="Quitar del pedido"
                        onClick={() => l.item && quitarLineaGuardada(l.item)}
                        className="grid h-9 w-9 place-items-center rounded-lg bg-rose-500/15 text-base active:scale-90 disabled:opacity-40"
                      >
                        🗑
                      </button>
                    )}
                    <span className="w-6 text-center text-sm font-black tabular-nums text-white">
                      {l.cantidad}
                    </span>
                    <button
                      type="button"
                      disabled={ocupado || !l.prodId}
                      aria-label="Más"
                      onClick={() => l.prodId && sumar(l.prodId)}
                      className="grid h-9 w-9 place-items-center rounded-lg bg-amber-400 text-lg font-black text-stone-950 active:scale-90 disabled:opacity-30"
                    >
                      +
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div
        className="space-y-2.5 border-t border-white/[0.08] bg-stone-950/70 p-3"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <div className="flex items-end justify-between">
          <span className="text-xs font-bold text-stone-300">
            Total · lo cobra caja
          </span>
          <span className="text-2xl font-black tabular-nums text-emerald-300">
            {fmtBs(totalAcumulado)}
          </span>
        </div>
        <button
          type="button"
          disabled={mandarDeshabilitado}
          onClick={mandarComanda}
          className={`w-full rounded-2xl py-3.5 text-sm font-black text-stone-950 shadow-lg transition active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-stone-700 disabled:text-stone-400 disabled:shadow-none ${
            extraParaLlevarEnMesa
              ? "bg-amber-400 shadow-amber-500/20"
              : "bg-emerald-400 shadow-emerald-500/20"
          }`}
        >
          {botonMandarTexto}
        </button>
      </div>
    </div>
  );

  const Tarjeta = vista === "fotos" ? TarjetaFoto : FilaLista;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-stone-900 shadow-2xl sm:h-[92dvh] sm:max-w-6xl sm:rounded-3xl sm:border sm:border-white/10">
        {/* Cabecera */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] px-3 py-2 sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-400/15 text-base font-black text-amber-300">
              {esLlevar ? "🛍️" : mesaCabeza?.numero}
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-extrabold text-white sm:text-base">
                {esLlevar ? "Pedido para llevar" : etiquetaGrupo}
              </h3>
              <p className="truncate text-[11px] text-stone-400">
                {esLlevar
                  ? pedidoActual?.cliente_nombre || "Sin referencia de cliente"
                  : mesaCabeza
                    ? `${mesaCabeza.zona} · ${
                        mesaCabeza.estado === "disponible"
                          ? "Libre hasta mandar comanda"
                          : mesaCabeza.estado === "ocupada"
                            ? "Ocupada"
                            : mesaCabeza.estado
                      }`
                    : ""}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
  {!esLlevar && mesaCabeza && (
    <button
      type="button"
      onClick={() => setExtraParaLlevarEnMesa((prev) => !prev)}
      className={`h-10 shrink-0 rounded-xl border px-2.5 text-xs font-extrabold transition active:scale-95 ${
        extraParaLlevarEnMesa
          ? "border-amber-300 bg-amber-400 text-stone-950"
          : "border-amber-400/35 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20"
      }`}
    >
      {extraParaLlevarEnMesa ? "🛍️ Llevar: ON" : "🛍️ Para llevar"}
    </button>
  )}
  <button
    type="button"
    onClick={pedirCerrar}
    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10 text-sm font-bold text-white active:scale-90"
    aria-label="Cerrar"
  >
    ✕
  </button>
</div>
        </div>

        {/* Aviso flotante */}
        {aviso && (
          <div className="pointer-events-none absolute inset-x-3 top-14 z-30 flex justify-center">
            <div
              role="status"
              className={`max-w-md rounded-xl border px-3.5 py-2 text-xs font-bold shadow-xl backdrop-blur ${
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

        <div className="relative flex min-h-0 flex-1">
          {/* Menú */}
          <section className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="shrink-0 space-y-1.5 border-b border-white/[0.07] p-2">
              <div className="flex gap-1.5">
                <div className="relative min-w-0 flex-1">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-stone-500">
                    🔍
                  </span>
                  <input
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        enterEnBusqueda();
                      }
                    }}
                    enterKeyHint="done"
                    placeholder="Buscar… (Enter añade el primero)"
                    className="h-10 w-full rounded-xl border border-white/10 bg-stone-950 pl-9 pr-9 text-base text-white placeholder:text-stone-500 focus:border-amber-400/60 focus:outline-none sm:text-sm"
                  />
                  {busqueda && (
                    <button
                      type="button"
                      onClick={() => setBusqueda("")}
                      aria-label="Borrar búsqueda"
                      className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-stone-400 active:scale-90"
                    >
                      ✕
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={cambiarVista}
                  aria-label={
                    vista === "fotos" ? "Ver como lista" : "Ver con fotos"
                  }
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-stone-950 text-base text-stone-200 active:scale-90"
                >
                  {vista === "fotos" ? "☰" : "▦"}
                </button>
              </div>
              <div className="-mx-2 flex gap-1.5 overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {["Todas", ...categorias.map((c) => c.nombre)].map((c) => {
                  const emoji = c === "Todas" ? "" : emojiCategoria.get(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCatFiltro(c)}
                      className={`h-8 shrink-0 whitespace-nowrap rounded-full px-3 text-xs font-bold transition active:scale-95 ${
                        catFiltro === c
                          ? "bg-amber-400 text-stone-950"
                          : "border border-white/10 bg-stone-950 text-stone-300"
                      }`}
                    >
                      {emoji ? `${emoji} ` : ""}
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
              {productosVisibles.length === 0 ? (
                <p className="py-12 text-center text-sm text-stone-500">
                  No hay productos con ese filtro.
                </p>
              ) : (
                <div
                  className={
                    vista === "fotos"
                      ? "grid grid-cols-3 gap-1.5 sm:grid-cols-4 xl:grid-cols-5"
                      : "grid grid-cols-1 gap-1.5 md:grid-cols-2"
                  }
                >
                  {productosVisibles.map((p) => (
                    <Tarjeta
                      key={p.id}
                      p={p}
                      cantidad={cantidades.get(p.id) || 0}
                      nuevo={borrador[p.id] || 0}
                      emoji={emojiCategoria.get(p.categoria) || "🍽️"}
                      sinStock={
                        Boolean(p.controlar_stock) &&
                        Number(p.stock_actual ?? 0) <= 0
                      }
                      onSumar={onSumar}
                      onRestar={onRestar}
                    />
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Pedido: columna fija en PC, pantalla completa en celular */}
          <aside
            className={`${
              verPedido ? "flex" : "hidden"
            } absolute inset-0 z-20 flex-col bg-stone-900 lg:static lg:z-auto lg:flex lg:w-[380px] lg:shrink-0 lg:border-l lg:border-white/[0.07]`}
          >
            {ticket}
          </aside>
        </div>

        {/* Barra inferior (solo celular, con el menú a la vista) */}
        {!verPedido && (
          <div
            className="flex shrink-0 gap-2 border-t border-white/[0.08] bg-stone-950/90 p-2 lg:hidden"
            style={{
              paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))",
            }}
          >
            <button
              type="button"
              onClick={() => setVerPedido(true)}
              className="flex h-12 min-w-0 flex-1 items-center justify-between gap-2 rounded-2xl border border-white/15 bg-stone-900 px-4 text-sm font-extrabold text-white active:scale-[0.98]"
            >
              <span className="truncate">
                🧾 {totalProductos}{" "}
                {totalProductos === 1 ? "producto" : "productos"}
              </span>
              <span className="tabular-nums text-emerald-300">
                {fmtBs(totalAcumulado)}
              </span>
            </button>
            <button
              type="button"
              disabled={mandarDeshabilitado}
              onClick={mandarComanda}
              className={`h-12 shrink-0 rounded-2xl px-5 text-sm font-black text-stone-950 shadow-lg active:scale-[0.97] disabled:bg-stone-700 disabled:text-stone-400 disabled:shadow-none ${
                extraParaLlevarEnMesa
                  ? "bg-amber-400 shadow-amber-500/20"
                  : "bg-emerald-400 shadow-emerald-500/20"
              }`}
            >
              {mandando ? "…" : extraParaLlevarEnMesa ? "🛍️ Mandar" : "📤 Mandar"}
            </button>
          </div>
        )}

        {/* Confirmar salida con productos sin mandar */}
        {confirmarSalida && (
          <div className="absolute inset-0 z-40 grid place-items-center bg-black/70 p-5">
            <div className="w-full max-w-sm space-y-3 rounded-3xl border border-amber-400/30 bg-stone-900 p-5 text-center">
              <p className="text-3xl">⚠️</p>
              <p className="text-base font-extrabold text-white">
                Tienes {unidadesBorrador}{" "}
                {unidadesBorrador === 1 ? "producto" : "productos"} sin mandar
              </p>
              <p className="text-xs text-stone-400">
                Si sales ahora, se pierden.
              </p>
              <div className="grid gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmarSalida(false)}
                  className="h-12 rounded-2xl bg-amber-400 text-sm font-black text-stone-950 active:scale-[0.98]"
                >
                  Seguir con el pedido
                </button>
                <button
                  type="button"
                  onClick={descartarYSalir}
                  className="h-11 rounded-2xl border border-rose-400/40 bg-rose-500/10 text-sm font-bold text-rose-200 active:scale-[0.98]"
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