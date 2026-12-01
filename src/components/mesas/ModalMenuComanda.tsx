"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { cobrarCuentaEnCaja } from "@/actions/caja.actions";
import {
  agregarItemAPedido,
  eliminarItemPedido,
  marcarMesaOcupadaPorComanda,
} from "@/actions/ventas-mesas.actions";
import {
  enviarCambioOAnulacionCocina,
  enviarComandaCocina,
  esEstacionImpresionLocalActiva,
  formatearHoraBolivia,
  guardarCantidadesComandadasPersistentes,
  imprimirReciboEnEstacion,
  leerCantidadesComandadasPersistentes,
  seleccionarItemsNuevosParaCocina,
  type ItemParaCocina,
} from "@/lib/print/comanda-cocina";
import {
  TicketComandaPanel,
  type LineaTicketComanda,
} from "./TicketComandaPanel";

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

export type MetodoPagoLlevar = "efectivo" | "qr" | "mixto";

type Aviso = { tipo: "ok" | "error" | "alerta"; texto: string };
type Borrador = Record<string, number>;
type Vista = "fotos" | "lista";

const VENTANA_EDICION_MS = 3 * 60 * 1000;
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

function obtenerCodigoLlevarDelDia(pedidosHoy: PedidoComanda[]) {
  const hoy = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/La_Paz",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const llevarHoy = pedidosHoy.filter((p) => {
    const esLlevarPedido = !p.mesa_id || p.origen === "llevar";
    if (!esLlevarPedido) return false;
    if (!p.created_at) return true;
    const diaPedido = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/La_Paz",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(p.created_at));
    return diaPedido === hoy;
  });

  const correlativo = llevarHoy.length + 1;
  return `LL-${String(correlativo).padStart(2, "0")}`;
}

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
    <div className="relative [contain-intrinsic-size:auto_135px] [content-visibility:auto]">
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
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-stone-800">
          {p.imagen_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={urlMini(p.imagen_url, 220)}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="grid h-full w-full place-items-center bg-gradient-to-br from-stone-800 to-stone-900 text-2xl">
              {emoji}
            </div>
          )}
          {cantidad > 0 && (
            <span className="absolute right-1 top-1 grid h-5 min-w-5 place-items-center rounded-full bg-amber-400 px-1 text-[11px] font-black tabular-nums text-stone-950 shadow">
              {cantidad}
            </span>
          )}
          {sinStock && (
            <span className="absolute inset-x-0 bottom-0 bg-rose-600/90 py-px text-center text-[9px] font-extrabold uppercase text-white">
              Agotado
            </span>
          )}
        </div>
        <div className="px-1.5 pb-1.5 pt-1">
          <p className="line-clamp-2 min-h-7 text-[11px] font-bold leading-3.5 text-white">
            {p.nombre}
          </p>
          <p className="text-[12px] font-extrabold tabular-nums text-amber-300">
            {fmtBs(Number(p.precio_base))}
          </p>
        </div>
      </button>

      {nuevo > 0 && (
        <button
          type="button"
          aria-label={`Quitar uno de ${p.nombre}`}
          onClick={() => onRestar(p.id)}
          className="absolute left-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-stone-950/85 text-base font-black text-white shadow backdrop-blur active:scale-90"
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
      className={`flex items-center gap-2 rounded-xl border px-1.5 py-1 [contain-intrinsic-size:auto_54px] [content-visibility:auto] ${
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
        <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-stone-800 text-lg">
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
          <span className="line-clamp-2 block text-[12px] font-bold leading-4 text-white">
            {p.nombre}
          </span>
          <span className="block text-[12px] font-extrabold tabular-nums text-amber-300">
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
            className="grid h-9 w-9 place-items-center rounded-lg bg-white/10 text-base font-black text-white active:scale-90"
          >
            −
          </button>
        )}
        {cantidad > 0 && (
          <span className="w-5 text-center text-xs font-black tabular-nums text-amber-300">
            {cantidad}
          </span>
        )}
        <button
          type="button"
          disabled={sinStock}
          aria-label={`Añadir ${p.nombre}`}
          onClick={() => onSumar(p.id)}
          className="grid h-9 w-9 place-items-center rounded-lg bg-amber-400 text-base font-black text-stone-950 active:scale-90 disabled:opacity-30"
        >
          +
        </button>
      </div>
    </div>
  );
});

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
  const [metodoPagoLlevar, setMetodoPagoLlevar] =
    useState<MetodoPagoLlevar>("efectivo");
  const [mixtoEfectivoLlevar, setMixtoEfectivoLlevar] = useState("");
  const [mixtoQrLlevar, setMixtoQrLlevar] = useState("");
  const [extraParaLlevarEnMesa, setExtraParaLlevarEnMesa] = useState(false);
  const [mesaVinculadaId, setMesaVinculadaId] = useState("");
  const [verPedido, setVerPedido] = useState(false);
  const [confirmarSalida, setConfirmarSalida] = useState(false);

  const [borradores, setBorradores] = useState<Record<string, Borrador>>({});
  const [horaCreacionItems, setHoraCreacionItems] = useState<
    Record<string, number>
  >({});
  const [ahoraMs, setAhoraMs] = useState<number>(() => Date.now());

  const [cantidadesComandadas, setCantidadesComandadas] = useState<
    Record<string, number>
  >({});
  const [idsInicialesBD, setIdsInicialesBD] = useState<Set<string>>(
    () => new Set(),
  );
  const [ultimoEnvioHora, setUltimoEnvioHora] = useState<string | null>(null);
  const [comandaBloqueada, setComandaBloqueada] = useState(false);
  const [mandando, setMandando] = useState(false);
  const [procesandoIds, setProcesandoIds] = useState<string[]>([]);
  const [aviso, setAviso] = useState<Aviso | null>(null);

  const onNotificarRef = useRef(onNotificar);
  const onActualizadoRef = useRef(onPedidoActualizado);
  onNotificarRef.current = onNotificar;
  onActualizadoRef.current = onPedidoActualizado;

  useEffect(() => {
    if (!abierto) return;
    setAhoraMs(Date.now());
    const id = setInterval(() => setAhoraMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [abierto]);

  const mesaCabeza = mesaActiva?.unida_con_id
    ? (todasLasMesas.find((m) => m.id === mesaActiva.unida_con_id) ??
      mesaActiva)
    : mesaActiva;

  const mesasUnidasACabeza = mesaCabeza
    ? todasLasMesas.filter((m) => m.unida_con_id === mesaCabeza.id)
    : [];

  const mesasDisponiblesParaVincular = useMemo(
    () =>
      todasLasMesas
        .filter(
          (m) => m.habilitada && m.estado === "ocupada" && !m.unida_con_id,
        )
        .map((m) => ({
          id: m.id,
          label: `${m.nombre || `Mesa ${m.numero}`} (${m.zona})`,
        })),
    [todasLasMesas],
  );

  const pedidoActual: PedidoComanda | null = esLlevar
    ? pedidoLlevarId
      ? (pedidos.find((p) => p.id === pedidoLlevarId) ?? null)
      : null
    : mesaCabeza
      ? (pedidos.find(
          (p) =>
            p.mesa_id === mesaCabeza.id &&
            ["abierto", "en_cocina", "por_cobrar"].includes(p.estado),
        ) ?? null)
      : null;

  const itemsMostrados = pedidoActual?.items ?? EMPTY_ITEMS;

  useEffect(() => {
    if (itemsMostrados.length === 0) return;

    const ahoraInicial = Date.now();
    setHoraCreacionItems((prev) => {
      const next = { ...prev };
      let cambio = false;
      for (const it of itemsMostrados) {
        if (next[it.id] === undefined) {
          const ts = it.created_at ? new Date(it.created_at).getTime() : NaN;
          next[it.id] = Number.isFinite(ts) ? ts : ahoraInicial;
          cambio = true;
        }
      }
      return cambio ? next : prev;
    });

    const persistidas = pedidoActual?.id
      ? leerCantidadesComandadasPersistentes(pedidoActual.id)
      : {};

    setIdsInicialesBD((prev) => {
      const next = new Set(prev);
      for (const it of itemsMostrados) {
        next.add(it.id);
      }
      return next;
    });

    setCantidadesComandadas((prev) => {
      const next = { ...persistidas, ...prev };
      for (const it of itemsMostrados) {
        if (next[it.id] === undefined) {
          next[it.id] = Number(it.cantidad || 1);
        }
      }
      return next;
    });
  }, [itemsMostrados, pedidoActual?.id]);

  const meseroActivoId =
    mesaCabeza?.mesero_actual_id || pedidoActual?.mesero_id || "";
  const nombreMeseroActual =
    meseros.find((ms) => ms.id === meseroActivoId)?.nombre ||
    (pedidoActual ? "Cajero asignado" : "Se asigna al mandar");

  const meseroOriginalId =
    pedidoActual?.mesero_id || mesaCabeza?.mesero_actual_id || "";
  const nombreMeseroOriginal =
    meseros.find((ms) => ms.id === meseroOriginalId)?.nombre ||
    nombreMeseroActual;

  const clave = esLlevar ? "llevar" : (mesaCabeza?.id ?? "sin-mesa");
  const borrador = borradores[clave] ?? EMPTY_BORRADOR;

  const codigoLlevar = useMemo(
    () => obtenerCodigoLlevarDelDia(pedidos),
    [pedidos],
  );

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

  const lineas = useMemo<LineaTicketComanda[]>(() => {
    const guardadas: LineaTicketComanda[] = itemsMostrados.map((it) => {
      const creadoMs = horaCreacionItems[it.id] ?? ahoraMs;
      const transcurridoMs = ahoraMs - creadoMs;
      const msRestantes = Math.max(0, VENTANA_EDICION_MS - transcurridoMs);
      const vencido3Min = transcurridoMs >= VENTANA_EDICION_MS;

      const cantGuardada = Number(it.cantidad || 1);
      const yaComandadaCant = Number(
        cantidadesComandadas[it.id] ?? cantGuardada,
      );
      const tienePendientePorMandar =
        !vencido3Min && cantGuardada > yaComandadaCant;

      const yaTieneEtiquetaEnviada =
        vencido3Min || (yaComandadaCant > 0 && !tienePendientePorMandar);

      return {
        key: it.id,
        nombre: it.nombre_item,
        cantidad: cantGuardada,
        subtotal: Number(it.subtotal || 0),
        nota: it.notas_item,
        item: it,
        prodId: porNombre.get(norm(it.nombre_item))?.id,
        comandaEnviada: yaTieneEtiquetaEnviada,
        bloqueadoEnCocina: vencido3Min,
        horaItem: formatearHoraBolivia(new Date(creadoMs)),
        msRestantesEdicion: msRestantes,
        puedeEditar: !vencido3Min && msRestantes > 0,
      };
    });

    const nuevas: LineaTicketComanda[] = [];
    for (const [id, n] of Object.entries(borrador)) {
      const prod = porId.get(id);
      if (!prod || n <= 0) continue;
      nuevas.push({
        key: `n:${id}`,
        nombre: prod.nombre,
        cantidad: n,
        subtotal: Number(prod.precio_base || 0) * n,
        prodId: id,
        nuevo: true,
        comandaEnviada: false,
        bloqueadoEnCocina: false,
        horaItem: formatearHoraBolivia(new Date(ahoraMs)),
        puedeEditar: true,
      });
    }
    return [...guardadas, ...nuevas];
  }, [
    itemsMostrados,
    borrador,
    porId,
    porNombre,
    cantidadesComandadas,
    horaCreacionItems,
    ahoraMs,
  ]);

  const totalProductos = lineas.reduce((s, l) => s + l.cantidad, 0);
  const unidadesBorrador = Object.values(borrador).reduce((s, n) => s + n, 0);
  const unidadesGuardadasSinEnviar = itemsMostrados.reduce((s, it) => {
    const creadoMs = horaCreacionItems[it.id] ?? ahoraMs;
    if (ahoraMs - creadoMs >= VENTANA_EDICION_MS) {
      return s;
    }
    if (!idsInicialesBD.has(it.id)) {
      return s + Number(it.cantidad || 1);
    }
    const baseComandada = Number(
      cantidadesComandadas[it.id] ?? it.cantidad ?? 1,
    );
    const delta = Number(it.cantidad || 1) - baseComandada;
    return s + Math.max(0, delta);
  }, 0);
  const porMandar = unidadesBorrador + unidadesGuardadasSinEnviar;

  const totalGuardado = Number(
    pedidoActual?.total ??
      itemsMostrados.reduce((s, it) => s + Number(it.subtotal || 0), 0),
  );
  const totalBorrador = lineas
    .filter((l) => l.nuevo)
    .reduce((s, l) => s + l.subtotal, 0);
  const totalAcumulado = totalGuardado + totalBorrador;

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
    clave,
    mesaCabeza,
    pedidoActual,
    clienteLlevar,
    codigoLlevar,
    extraParaLlevarEnMesa,
    mesaVinculadaId,
    itemsMostrados,
    cantidadesComandadas,
    idsInicialesBD,
    horaCreacionItems,
    nombreMeseroActual,
    totalAcumulado,
    metodoPagoLlevar,
    mixtoEfectivoLlevar,
    mixtoQrLlevar,
  });
  ctx.current = {
    esLlevar,
    clave,
    mesaCabeza,
    pedidoActual,
    clienteLlevar,
    codigoLlevar,
    extraParaLlevarEnMesa,
    mesaVinculadaId,
    itemsMostrados,
    cantidadesComandadas,
    idsInicialesBD,
    horaCreacionItems,
    nombreMeseroActual,
    totalAcumulado,
    metodoPagoLlevar,
    mixtoEfectivoLlevar,
    mixtoQrLlevar,
  };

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
      return;
    }

    setBusqueda("");
    setCatFiltro("Todas");
    setConfirmarSalida(false);
    setComandaBloqueada(false);
    setUltimoEnvioHora(null);
    setAviso(null);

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
      setMesaVinculadaId(mesaActiva?.id ?? "");
    }
  }, [abierto, esLlevar, mesaActiva?.id]);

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

  async function quitarLineaGuardada(it: ItemPedidoComanda) {
    const creadoMs = horaCreacionItems[it.id] ?? Date.now();
    if (Date.now() - creadoMs >= VENTANA_EDICION_MS) {
      notificar(
        "alerta",
        "Producto en cocina (bloqueado): pasaron los 3 minutos para editar o quitar.",
      );
      return;
    }

    if (procesandoIds.includes(it.id)) return;
    setProcesandoIds((p) => [...p, it.id]);
    try {
      const yaEstabaComandado = Number(cantidadesComandadas[it.id] || 0) > 0;
      const res = await eliminarItemPedido(it.id);
      if (res?.error) {
        notificar("error", res.error);
        return;
      }

      if (yaEstabaComandado) {
        const quienRecibe = clienteLlevar.trim();
        const destino = esLlevar
          ? `[PARA LLEVAR] ${codigoLlevar}${quienRecibe ? ` · ${quienRecibe}` : ""}`
          : extraParaLlevarEnMesa
            ? `[PARA LLEVAR] ${codigoLlevar} · ${mesaCabeza?.nombre || `Mesa ${mesaCabeza?.numero ?? ""}`}${quienRecibe ? ` (${quienRecibe})` : ""}`
            : mesaCabeza?.nombre || `Mesa ${mesaCabeza?.numero ?? ""}`;

        await enviarCambioOAnulacionCocina({
          pedidoId: pedidoActual?.id ?? null,
          mesaId: mesaCabeza?.id ?? null,
          mesero: nombreMeseroActual,
          destino,
          tipoCambio: "ANULACION",
          itemQuitado: {
            nombre: it.nombre_item,
            cantidad: Number(it.cantidad || 1),
            notas: it.notas_item,
          },
          soloRemoto: !esEstacionImpresionLocalActiva(),
        }).catch(() => null);

        notificar(
          "alerta",
          `Anulado "${it.nombre_item}" en BD y avisado a cocina (ANULAR).`,
        );
      } else {
        notificar("ok", `Quitado "${it.nombre_item}" del pedido.`);
      }

      setComandaBloqueada(false);
      await onActualizadoRef.current?.();
      router.refresh();
    } finally {
      setProcesandoIds((p) => p.filter((x) => x !== it.id));
    }
  }

  async function mandarComanda() {
    if (mandando || comandaBloqueada || porMandar === 0) return;

    const quienRecibe = clienteLlevar.trim();
    if (esLlevar && !quienRecibe) {
      notificar(
        "alerta",
        "Escribe el nombre de quién recibe el pedido para llevar.",
      );
      return;
    }

    const totalActualPedido = Number(totalAcumulado || 0);
    const efMixto = Math.max(0, Number(mixtoEfectivoLlevar) || 0);
    const qrMixto = Math.max(0, Number(mixtoQrLlevar) || 0);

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

    setMandando(true);
    setAviso(null);

    const claveEnvio = clave;
    const lote = Object.entries(borrador);
    const llevar = esLlevar;
    const extraLlevar = !llevar && extraParaLlevarEnMesa;
    const mesaDestinoId = extraLlevar
      ? mesaVinculadaId || mesaCabeza?.id || null
      : (mesaCabeza?.id ?? null);

    const etiquetaClienteLlevar = quienRecibe
      ? `${codigoLlevar} - ${quienRecibe}`
      : `${codigoLlevar} - Llevar`;

    try {
      const guardados: Borrador = {};
      const fallos: string[] = [];
      let pedidoId = pedidoActual?.id ?? null;

      const alta = async (prodId: string, cant: number, pid: string | null) => {
        try {
          const res = await agregarItemAPedido({
            pedidoId: pid,
            mesaId: llevar ? null : mesaDestinoId,
            clienteNombre: llevar
              ? etiquetaClienteLlevar
              : extraLlevar && quienRecibe
                ? `${codigoLlevar} (${quienRecibe})`
                : null,
            menuItemId: prodId,
            cantidad: cant,
            personalizaciones: [],
            notasItem: extraLlevar
              ? `PARA LLEVAR ${codigoLlevar}${quienRecibe ? ` · Recibe: ${quienRecibe}` : ""}`
              : null,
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
      if (!llevar && mesaDestinoId && mesaCabeza?.estado !== "ocupada") {
        tareas.push(
          marcarMesaOcupadaPorComanda(mesaDestinoId).then((r) => {
            if (r?.error) fallos.push(r.error);
          }),
        );
      }
      await Promise.all(tareas);
      await new Promise((r) => setTimeout(r, 200));

      const c = ctx.current;
      const pidFinal = c.pedidoActual?.id ?? pedidoId;
      const ahoraEnvioMs = Date.now();
      const horaEnvio = formatearHoraBolivia(new Date(ahoraEnvioMs));
      const baseConocida: Record<string, number> = {
        ...leerCantidadesComandadasPersistentes(pidFinal),
        ...c.cantidadesComandadas,
      };

      const candidatos = c.itemsMostrados.filter((it) => {
        const creadoMs = c.horaCreacionItems[it.id] ?? ahoraEnvioMs;
        if (ahoraEnvioMs - creadoMs >= VENTANA_EDICION_MS) return false;
        if (!c.idsInicialesBD.has(it.id)) return true;
        const previa = Number(baseConocida[it.id] ?? it.cantidad ?? 1);
        return Number(it.cantidad || 1) > previa;
      });

      const yaComandadasSoloViejos: Record<string, number> = {};
      for (const it of c.itemsMostrados) {
        const esCandidato = candidatos.some((cand) => cand.id === it.id);
        if (!esCandidato) {
          yaComandadasSoloViejos[it.id] = Number(it.cantidad || 1);
        } else if (c.idsInicialesBD.has(it.id)) {
          yaComandadasSoloViejos[it.id] = Number(baseConocida[it.id] ?? 0);
        } else {
          yaComandadasSoloViejos[it.id] = 0;
        }
      }

      let nuevos: ItemParaCocina[] = seleccionarItemsNuevosParaCocina({
        itemsGuardados: candidatos,
        cantidadesYaComandadas: yaComandadasSoloViejos,
        horaEnvio,
      });

      if (nuevos.length === 0 && Object.keys(guardados).length > 0) {
        nuevos = Object.entries(guardados)
          .filter(([, cant]) => cant > 0)
          .map(([prodId, cant]) => ({
            id: `temp-${prodId}-${ahoraEnvioMs}`,
            nombre: porId.get(prodId)?.nombre ?? "Producto",
            cantidad: cant,
            notas: extraLlevar
              ? `PARA LLEVAR ${codigoLlevar}${quienRecibe ? ` · Recibe: ${quienRecibe}` : ""}`
              : null,
            horaPedido: horaEnvio,
            recienPedido: true,
          }));
      }

      if (nuevos.length === 0) {
        notificar("alerta", "No hay productos nuevos por mandar a cocina.");
        return;
      }

      const mesaNombre =
        mesasDisponiblesParaVincular.find((m) => m.id === mesaDestinoId)
          ?.label ||
        c.mesaCabeza?.nombre ||
        `Mesa ${c.mesaCabeza?.numero ?? ""}`;

      const destino = llevar
        ? `[PARA LLEVAR] ${codigoLlevar} · ${quienRecibe}`
        : extraLlevar
          ? `[PARA LLEVAR] ${codigoLlevar} · ${mesaNombre}${quienRecibe ? ` · Recibe: ${quienRecibe}` : ""}`
          : mesaNombre;

      const entregaA = llevar
        ? `${codigoLlevar} · Entregar a: ${quienRecibe}`
        : extraLlevar
          ? `Dejar en ${mesaNombre} · Entregar a: ${quienRecibe || "Cliente de la mesa"} (Para llevar)`
          : `Dejar en: ${mesaNombre}`;

      let impresionOk = false;
      try {
        const resImpresion = await enviarComandaCocina({
          pedidoId: pidFinal,
          mesaId: llevar ? null : mesaDestinoId,
          mesero: c.nombreMeseroActual,
          destino,
          entregaA,
          horaEnvio,
          items: nuevos,
          soloRemoto: !esEstacionImpresionLocalActiva(),
        });
        impresionOk = resImpresion.ok;
      } catch {
        impresionOk = false;
      }

      if (llevar && pidFinal) {
        const itemsRecibo =
          c.itemsMostrados.length > 0
            ? c.itemsMostrados.map((it) => ({
                nombre: it.nombre_item,
                cantidad: Number(it.cantidad || 1),
                subtotal: Number(it.subtotal || 0),
                notas: it.notas_item,
              }))
            : nuevos.map((n) => ({
                nombre: n.nombre,
                cantidad: Number(n.cantidad || 1),
                subtotal:
                  Number(porNombre.get(norm(n.nombre))?.precio_base || 0) *
                  Number(n.cantidad || 1),
                notas: n.notas,
              }));

        const subtotalRecibo = itemsRecibo.reduce(
          (acc, it) => acc + Number(it.subtotal || 0),
          0,
        );

        if (metodoPagoLlevar === "mixto") {
          const supabase = createClient();
          const {
            data: { user },
          } = await supabase.auth.getUser();
          const uid = user?.id ?? null;

          await supabase.from("cobros").delete().eq("pedido_id", pidFinal);
          await supabase.from("cobros").insert([
            {
              pedido_id: pidFinal,
              mesero_id: uid,
              registrado_por: uid,
              metodo: "efectivo",
              monto: efMixto,
              propina: 0,
              validado_en_caja: true,
              validado_por: uid,
              validado_en: new Date().toISOString(),
            },
            {
              pedido_id: pidFinal,
              mesero_id: uid,
              registrado_por: uid,
              metodo: "qr",
              monto: qrMixto,
              propina: 0,
              validado_en_caja: true,
              validado_por: uid,
              validado_en: new Date().toISOString(),
            },
          ]);
          await supabase
            .from("pedidos")
            .update({ estado: "pagado", updated_at: new Date().toISOString() })
            .eq("id", pidFinal);
        } else {
          const resCobro = await cobrarCuentaEnCaja({
            pedidoId: pidFinal,
            metodo: metodoPagoLlevar,
            propina: 0,
          });
          if (resCobro?.error) {
            notificar("error", resCobro.error);
            return;
          }
        }

        await imprimirReciboEnEstacion({
          pedidoId: pidFinal,
          mesaId: null,
          destino: `[PARA LLEVAR] ${codigoLlevar} · ${quienRecibe}`,
          entregaA: `${codigoLlevar} · Entregar a: ${quienRecibe}`,
          mesero: c.nombreMeseroActual,
          metodo: metodoPagoLlevar,
          subtotal: subtotalRecibo,
          propina: 0,
          total: subtotalRecibo,
          montoPagado:
            metodoPagoLlevar === "mixto"
              ? Number((efMixto + qrMixto).toFixed(2))
              : subtotalRecibo,
          cambio: 0,
          nota:
            metodoPagoLlevar === "mixto"
              ? `Mixto: Efectivo Bs ${efMixto.toFixed(2)} + QR Bs ${qrMixto.toFixed(2)}`
              : `Pago ${metodoPagoLlevar.toUpperCase()}`,
          items: itemsRecibo,
          soloRemoto: !esEstacionImpresionLocalActiva(),
        }).catch(() => null);
      }

      setUltimoEnvioHora(horaEnvio);
      setComandaBloqueada(true);

      const actualizadas: Record<string, number> = { ...baseConocida };
      for (const it of c.itemsMostrados) {
        actualizadas[it.id] = Number(it.cantidad || 1);
      }
      setCantidadesComandadas(actualizadas);
      setIdsInicialesBD(new Set(c.itemsMostrados.map((it) => it.id)));
      if (pidFinal) {
        guardarCantidadesComandadasPersistentes(pidFinal, actualizadas);
      }

      const unidades = nuevos.reduce((s, x) => s + Number(x.cantidad || 1), 0);
      notificar(
        impresionOk ? "ok" : "alerta",
        impresionOk
          ? `Comanda${llevar ? ` y recibo (${metodoPagoLlevar.toUpperCase()})` : ""} enviada ${horaEnvio} · ${unidades} ${unidades === 1 ? "producto nuevo" : "productos nuevos"}.`
          : `Comanda enviada ${horaEnvio}. Revisa la estación de impresión.`,
      );
    } finally {
      setMandando(false);
    }
  }

  function enterEnBusqueda() {
    const primero = productosVisibles[0];
    if (!primero) return;
    if (
      Boolean(primero.controlar_stock) &&
      Number(primero.stock_actual ?? 0) <= 0
    )
      return;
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

  const botonMandarTexto = mandando
    ? "Mandando…"
    : porMandar > 0
      ? esLlevar
        ? `📤 Mandar y cobrar (${metodoPagoLlevar.toUpperCase()})`
        : `📤 Mandar ${porMandar} ${porMandar === 1 ? "producto nuevo" : "productos nuevos"}`
      : ultimoEnvioHora
        ? `✓ Comanda enviada ${ultimoEnvioHora}`
        : "Añade productos";

  const mandarDeshabilitado = mandando || comandaBloqueada || porMandar === 0;
  const esMesaOcupada = !esLlevar && mesaCabeza?.estado === "ocupada";
  const mostrarBloqueLlevar = esLlevar || extraParaLlevarEnMesa;

  const Tarjeta = vista === "fotos" ? TarjetaFoto : FilaLista;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-3">
      <div className="relative flex h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-stone-900 shadow-2xl sm:h-[82dvh] sm:max-w-4xl sm:rounded-3xl">
        <div className="flex shrink-0 items-center justify-between gap-2.5 border-b border-white/[0.07] px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-amber-400/15 text-sm font-black text-amber-300">
              {esLlevar ? "🛍️" : mesaCabeza?.numero}
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-extrabold text-white">
                {esLlevar
                  ? `${codigoLlevar} · Pedido para llevar`
                  : etiquetaGrupo}
              </h3>
              <p className="truncate text-[10px] text-stone-400">
                {esLlevar
                  ? clienteLlevar.trim()
                    ? `Recibe: ${clienteLlevar.trim()} · ${metodoPagoLlevar.toUpperCase()}`
                    : "Indica quién recibe el pedido"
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

          <div className="flex items-center gap-1.5">
            {esMesaOcupada && (
              <button
                type="button"
                onClick={() => {
                  setExtraParaLlevarEnMesa((prev) => {
                    const sig = !prev;
                    if (sig && mesaCabeza?.id) {
                      setMesaVinculadaId(mesaCabeza.id);
                    }
                    return sig;
                  });
                }}
                className={`rounded-xl px-2.5 py-1.5 text-[11px] font-black transition active:scale-95 ${
                  extraParaLlevarEnMesa
                    ? "bg-amber-400 text-stone-950"
                    : "border border-amber-400/40 bg-amber-400/10 text-amber-200"
                }`}
              >
                {extraParaLlevarEnMesa ? "🛍️ Llevar activo" : "🛍️ Para llevar"}
              </button>
            )}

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

        <div className="relative flex min-h-0 flex-1">
          <section className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="shrink-0 space-y-1.5 border-b border-white/[0.07] p-2">
              <div className="flex gap-1.5">
                <div className="relative min-w-0 flex-1">
                  <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-stone-500">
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
                    className="h-9 w-full rounded-xl border border-white/10 bg-stone-950 pl-8 pr-8 text-sm text-white placeholder:text-stone-500 focus:border-amber-400/60 focus:outline-none"
                  />
                  {busqueda && (
                    <button
                      type="button"
                      onClick={() => setBusqueda("")}
                      aria-label="Borrar búsqueda"
                      className="absolute right-1 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-xs text-stone-400 active:scale-90"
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
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-stone-950 text-sm text-stone-200 active:scale-90"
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
                      className={`h-7 shrink-0 whitespace-nowrap rounded-full px-2.5 text-[11px] font-bold transition active:scale-95 ${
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
                <p className="py-10 text-center text-xs text-stone-500">
                  No hay productos con ese filtro.
                </p>
              ) : (
                <div
                  className={
                    vista === "fotos"
                      ? "grid grid-cols-3 gap-1.5 sm:grid-cols-4"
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

          <aside
            className={`${
              verPedido ? "flex" : "hidden"
            } absolute inset-0 z-20 flex-col bg-stone-900 lg:static lg:z-auto lg:flex lg:w-[320px] lg:shrink-0 lg:border-l lg:border-white/[0.07]`}
          >
            {esLlevar && (
              <div className="shrink-0 space-y-2 border-b border-white/[0.08] bg-stone-950/80 p-2.5">
                <div className="grid grid-cols-3 gap-1.5">
                  {(["efectivo", "qr", "mixto"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMetodoPagoLlevar(m)}
                      className={`rounded-lg border py-1.5 text-[11px] font-black uppercase transition ${
                        metodoPagoLlevar === m
                          ? "border-amber-400 bg-amber-400 text-stone-950"
                          : "border-white/10 bg-stone-900 text-stone-300"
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

                {metodoPagoLlevar === "mixto" && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={mixtoEfectivoLlevar}
                      onChange={(e) => setMixtoEfectivoLlevar(e.target.value)}
                      placeholder="Efectivo (Bs)"
                      className="h-8 w-full rounded-lg border border-white/10 bg-stone-900 px-2.5 text-xs text-white placeholder:text-stone-500"
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={mixtoQrLlevar}
                      onChange={(e) => setMixtoQrLlevar(e.target.value)}
                      placeholder="QR (Bs)"
                      className="h-8 w-full rounded-lg border border-white/10 bg-stone-900 px-2.5 text-xs text-white placeholder:text-stone-500"
                    />
                  </div>
                )}
              </div>
            )}

            <TicketComandaPanel
              esLlevar={esLlevar}
              mostrarBloqueLlevar={mostrarBloqueLlevar}
              codigoLlevar={codigoLlevar}
              clienteLlevar={clienteLlevar}
              onChangeClienteLlevar={setClienteLlevar}
              mesaVinculadaId={mesaVinculadaId}
              mesasDisponiblesParaVincular={mesasDisponiblesParaVincular}
              onChangeMesaVinculada={setMesaVinculadaId}
              pedidoActual={pedidoActual}
              nombreMeseroOriginal={nombreMeseroOriginal}
              ultimoEnvioHora={ultimoEnvioHora}
              totalProductos={totalProductos}
              lineas={lineas}
              porId={porId}
              emojiCategoria={emojiCategoria}
              urlMini={urlMini}
              procesandoIds={procesandoIds}
              onVolverMenu={() => setVerPedido(false)}
              onSumar={onSumar}
              onRestar={onRestar}
              onQuitarGuardado={quitarLineaGuardada}
              totalAcumulado={totalAcumulado}
              botonMandarTexto={botonMandarTexto}
              mandarDeshabilitado={mandarDeshabilitado}
              onMandar={mandarComanda}
            />
          </aside>
        </div>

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
              className="flex h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-white/15 bg-stone-900 px-3.5 text-xs font-extrabold text-white active:scale-[0.98]"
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
              className="h-11 shrink-0 rounded-xl bg-emerald-400 px-4 text-xs font-black text-stone-950 shadow-lg shadow-emerald-500/20 active:scale-[0.97] disabled:bg-stone-700 disabled:text-stone-400 disabled:shadow-none"
            >
              {mandando
                ? "…"
                : esLlevar
                  ? `📤 ${metodoPagoLlevar.toUpperCase()}`
                  : "📤 Mandar"}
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
