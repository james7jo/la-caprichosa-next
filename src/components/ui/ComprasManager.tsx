"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  eliminarCompraGasto,
  registrarCompraGasto,
  type OrigenEgresoTipo,
} from "@/actions/compras.actions";

export type ItemMenuCorto = {
  id: string;
  nombre: string;
  categoria: string;
  tipo_item?: "plato" | "unidad" | null;
  stock_actual: number;
};

export type EmpleadoCorto = {
  id: string;
  nombre: string;
  rol: string;
};

export type CompraGastoItem = {
  id: string;
  concepto: string;
  categoria_gasto: string;
  monto: number;
  fecha_compra: string;
  menu_item_id?: string | null;
  cantidad_sumada: number;
  nota?: string | null;
};

function obtenerFechaBoliviaStr(date = new Date()): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/La_Paz",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const anio = partes.find((p) => p.type === "year")?.value ?? "2026";
  const mes = partes.find((p) => p.type === "month")?.value ?? "01";
  const dia = partes.find((p) => p.type === "day")?.value ?? "01";
  return `${anio}-${mes}-${dia}`;
}

function esItemPorUnidad(item: ItemMenuCorto): boolean {
  if (item.tipo_item === "unidad") return true;
  if (item.tipo_item === "plato") return false;
  const cat = item.categoria.trim().toLowerCase();
  return (
    cat.includes("bebida") ||
    cat.includes("soda") ||
    cat.includes("vino") ||
    cat.includes("cerveza") ||
    cat.includes("refresco")
  );
}

export function ComprasManager({
  comprasIniciales,
  itemsMenu,
  empleados = [],
  ventasHoyBs = 0,
  fechaHoyBo,
}: {
  comprasIniciales: CompraGastoItem[];
  itemsMenu: ItemMenuCorto[];
  empleados?: EmpleadoCorto[];
  ventasHoyBs?: number;
  fechaHoyBo?: string;
}) {
  const router = useRouter();
  const hoyStr = fechaHoyBo || obtenerFechaBoliviaStr();

  const [compras, setCompras] = useState<CompraGastoItem[]>(comprasIniciales);
  const [listaEmpleados, setListaEmpleados] =
    useState<EmpleadoCorto[]>(empleados);
  const [enQueGasto, setEnQueGasto] = useState("");
  const [concepto, setConcepto] = useState("");
  const [monto, setMonto] = useState("");
  const [fechaCompra, setFechaCompra] = useState<string>(hoyStr);
  const [origenTipo, setOrigenTipo] = useState<OrigenEgresoTipo>("general");
  const [empleadoId, setEmpleadoId] = useState<string>("");
  const [menuItemId, setMenuItemId] = useState("");
  const [cantidadSumada, setCantidadSumada] = useState("0");
  const [nota, setNota] = useState("");
  const [filtroFecha, setFiltroFecha] = useState<string>("");

  const [mensaje, setMensaje] = useState<{
    tipo: "ok" | "error";
    texto: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setCompras(comprasIniciales);
  }, [comprasIniciales]);

  useEffect(() => {
    if (fechaHoyBo) {
      setFechaCompra(fechaHoyBo);
    }
  }, [fechaHoyBo]);

  useEffect(() => {
    if (empleados.length > 0) {
      setListaEmpleados(empleados);
      return;
    }

    let activo = true;
    void (async () => {
      const supabase = createClient();
      const { data } = await supabase
        .from("profiles")
        .select("id, nombre, username, rol, activo")
        .order("nombre", { ascending: true });

      if (!activo || !data) return;
      const filtrados: EmpleadoCorto[] = data
        .filter(
          (p) =>
            String(p.rol || "").toLowerCase() !== "admin" && p.activo !== false,
        )
        .map((p) => ({
          id: String(p.id),
          nombre: String(p.nombre || p.username || "Personal"),
          rol: String(p.rol || "mesero"),
        }));
      setListaEmpleados(filtrados);
    })();

    return () => {
      activo = false;
    };
  }, [empleados]);

  const itemsPorUnidad = itemsMenu.filter(esItemPorUnidad);
  const empleadoSeleccionado = listaEmpleados.find((e) => e.id === empleadoId);

  function handleRegistrar(e: React.FormEvent) {
    e.preventDefault();
    setMensaje(null);

    const detalleGasto =
      enQueGasto.trim() || concepto.trim() || "Gasto general";
    const conceptoFinal =
      concepto.trim() || enQueGasto.trim() || "Gasto del día";

    startTransition(async () => {
      const res = await registrarCompraGasto({
        concepto: conceptoFinal,
        categoria_gasto: detalleGasto,
        monto: Number(monto),
        fecha_compra: fechaCompra,
        origen_tipo: origenTipo,
        empleado_id: origenTipo === "empleado" ? empleadoId || null : null,
        empleado_nombre:
          origenTipo === "empleado" ? empleadoSeleccionado?.nombre || "" : "",
        menu_item_id: menuItemId || null,
        cantidad_sumada: Number(cantidadSumada),
        nota,
      });

      if (res?.error) {
        setMensaje({ tipo: "error", texto: res.error });
        return;
      }

      setMensaje({
        tipo: "ok",
        texto: `Egreso guardado por Bs ${Number(monto).toFixed(2)}.`,
      });
      setEnQueGasto("");
      setConcepto("");
      setMonto("");
      setOrigenTipo("general");
      setEmpleadoId("");
      setMenuItemId("");
      setCantidadSumada("0");
      setNota("");
      router.refresh();
    });
  }

  function handleEliminar(id: string, conceptoItem: string) {
    setMensaje(null);
    if (!window.confirm(`¿Eliminar el registro "${conceptoItem}"?`)) return;

    startTransition(async () => {
      const res = await eliminarCompraGasto(id);
      if (res?.error) {
        setMensaje({ tipo: "error", texto: res.error });
        return;
      }
      setCompras((prev) => prev.filter((c) => c.id !== id));
      setMensaje({ tipo: "ok", texto: "Registro eliminado." });
      router.refresh();
    });
  }

  const gastosHoyBs = compras
    .filter((c) => c.fecha_compra === hoyStr)
    .reduce((acc, c) => acc + Number(c.monto || 0), 0);

  const balanceHoyBs = ventasHoyBs - gastosHoyBs;

  const comprasFiltradas = filtroFecha
    ? compras.filter((c) => c.fecha_compra === filtroFecha)
    : compras;

  const totalFiltradoBs = comprasFiltradas.reduce(
    (acc, c) => acc + Number(c.monto || 0),
    0,
  );

  const nombreMenuMap = new Map(itemsMenu.map((i) => [i.id, i.nombre]));

  return (
    <div className="space-y-6">
      {mensaje && (
        <div
          className={`rounded-2xl border px-4 py-3 text-sm font-medium ${
            mensaje.tipo === "ok"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          {mensaje.texto}
        </div>
      )}

      {/* Resumen del día en hora Bolivia */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-3xl border border-white/[0.07] bg-stone-900/80 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">
            Ventas hoy ({hoyStr})
          </p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-300">
            Bs {ventasHoyBs.toFixed(2)}
          </p>
        </div>

        <div className="rounded-3xl border border-white/[0.07] bg-stone-900/80 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">
            Egresos / gastos hoy
          </p>
          <p className="mt-1 text-2xl font-extrabold text-amber-300">
            Bs {gastosHoyBs.toFixed(2)}
          </p>
        </div>

        <div className="rounded-3xl border border-white/[0.07] bg-stone-900/80 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">
            Balance día (Ventas − Gastos)
          </p>
          <p
            className={`mt-1 text-2xl font-extrabold ${
              balanceHoyBs >= 0 ? "text-white" : "text-rose-300"
            }`}
          >
            Bs {balanceHoyBs.toFixed(2)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Formulario rápido de egreso / compra */}
        <form
          onSubmit={handleRegistrar}
          className="h-fit space-y-4 rounded-3xl border border-white/[0.07] bg-gradient-to-b from-stone-900 to-stone-900/60 p-5 shadow-lg lg:col-span-5"
        >
          <h2 className="text-lg font-extrabold text-white">
            🧾 Registrar egreso / gasto
          </h2>

          <div className="space-y-1">
            <label className="text-xs font-semibold uppercase tracking-wider text-stone-400">
              ¿En qué gastó?
            </label>
            <input
              value={enQueGasto}
              onChange={(e) => setEnQueGasto(e.target.value)}
              placeholder="Ej. Alquiler, Carbón, Sodas, Pañales..."
              className="w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-sm text-white placeholder:text-stone-600 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold uppercase tracking-wider text-stone-400">
              Detalle / concepto
            </label>
            <input
              value={concepto}
              onChange={(e) => setConcepto(e.target.value)}
              placeholder="Ej. 2 bolsas de carbón, pago del mes..."
              className="w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-sm text-white placeholder:text-stone-600 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                Monto (Bs)
              </label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                value={monto}
                onChange={(e) => setMonto(e.target.value)}
                required
                placeholder="Ej. 20"
                className="w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-sm text-white placeholder:text-stone-600 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                Fecha
              </label>
              <input
                type="date"
                value={fechaCompra}
                onChange={(e) => setFechaCompra(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          {/* Origen del dinero: Caja general vs Pedido a un empleado */}
          <div className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-stone-950/60 p-3.5">
            <p className="text-xs font-bold text-amber-300">
              ¿De dónde sale el dinero?
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setOrigenTipo("general");
                  setEmpleadoId("");
                }}
                className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                  origenTipo === "general"
                    ? "border-amber-400/50 bg-amber-400/15 text-amber-200"
                    : "border-white/10 bg-stone-900 text-stone-400 hover:bg-white/5"
                }`}
              >
                Caja general / Fondo
              </button>
              <button
                type="button"
                onClick={() => setOrigenTipo("empleado")}
                className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                  origenTipo === "empleado"
                    ? "border-amber-400/50 bg-amber-400/15 text-amber-200"
                    : "border-white/10 bg-stone-900 text-stone-400 hover:bg-white/5"
                }`}
              >
                Pedir a mesero/cajero
              </button>
            </div>

            {origenTipo === "empleado" && (
              <select
                value={empleadoId}
                onChange={(e) => setEmpleadoId(e.target.value)}
                required
                className="w-full rounded-xl border border-white/10 bg-stone-900 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
              >
                <option value="">Selecciona mesero o cajero...</option>
                {listaEmpleados.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.nombre} ({emp.rol})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Sumar stock por unidad */}
          <div className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-stone-950/60 p-3.5">
            <p className="text-xs font-bold text-amber-300">
              Sumar stock por unidad
            </p>
            <select
              value={menuItemId}
              onChange={(e) => setMenuItemId(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-stone-900 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
            >
              <option value="">Ninguno</option>
              {itemsPorUnidad.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.nombre} (Stock: {item.stock_actual})
                </option>
              ))}
            </select>

            {menuItemId && (
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-400">
                  Cantidad
                </label>
                <input
                  type="number"
                  min="0"
                  value={cantidadSumada}
                  onChange={(e) => setCantidadSumada(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-stone-900 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold uppercase tracking-wider text-stone-400">
              Nota (opcional)
            </label>
            <input
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Ej. Sacado de lo vendido hoy, proveedor..."
              className="w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-sm text-white placeholder:text-stone-600 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={isPending}
            className="w-full rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 py-3 text-sm font-extrabold text-stone-950 shadow-lg shadow-orange-600/20 transition hover:brightness-110 active:scale-95 disabled:opacity-50"
          >
            {isPending ? "Guardando..." : "Guardar egreso"}
          </button>
        </form>

        {/* Historial desglosado de egresos / gastos */}
        <div className="overflow-hidden rounded-3xl border border-white/[0.07] bg-gradient-to-b from-stone-900 to-stone-900/60 shadow-lg lg:col-span-7">
          <div className="flex flex-col gap-3 border-b border-white/[0.07] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-extrabold text-white">
                Desglose de egresos / gastos
              </h2>
              <p className="text-xs text-stone-400">
                Total mostrado: Bs {totalFiltradoBs.toFixed(2)} (
                {comprasFiltradas.length} registro(s))
              </p>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="date"
                value={filtroFecha}
                onChange={(e) => setFiltroFecha(e.target.value)}
                className="rounded-xl border border-white/10 bg-stone-950 px-3 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
              />
              {filtroFecha && (
                <button
                  type="button"
                  onClick={() => setFiltroFecha("")}
                  className="rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-stone-300 hover:bg-white/10"
                >
                  Todas
                </button>
              )}
            </div>
          </div>

          {comprasFiltradas.length === 0 ? (
            <div className="p-8 text-center text-sm text-stone-400">
              No hay registros en este filtro.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.05]">
              {comprasFiltradas.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-white/[0.02]"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-bold text-white">
                        {c.concepto}
                      </p>
                      <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
                        {c.categoria_gasto}
                      </span>
                      <span className="text-xs text-stone-500">
                        {c.fecha_compra}
                      </span>
                    </div>

                    {(c.menu_item_id && c.cantidad_sumada > 0) || c.nota ? (
                      <p className="text-xs text-stone-400">
                        {c.menu_item_id && c.cantidad_sumada > 0
                          ? `+${c.cantidad_sumada} en ${nombreMenuMap.get(c.menu_item_id) ?? "stock"}`
                          : ""}
                        {c.menu_item_id && c.cantidad_sumada > 0 && c.nota
                          ? " · "
                          : ""}
                        {c.nota ?? ""}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-sm font-extrabold text-amber-300">
                      Bs {Number(c.monto).toFixed(2)}
                    </span>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleEliminar(c.id, c.concepto)}
                      className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-bold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
