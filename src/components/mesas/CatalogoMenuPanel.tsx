"use client";

import { memo, useMemo } from "react";
import type { CategoriaComanda, ProductoComanda } from "./ModalMenuComanda";

type Vista = "fotos" | "lista";

type PropsTarjeta = {
  p: ProductoComanda;
  cantidad: number;
  nuevo: number;
  emoji: string;
  sinStock: boolean;
  onSumar: (id: string) => void;
  onRestar: (id: string) => void;
};

const fmtBs = (n: number) => `Bs ${Number(n || 0).toFixed(2)}`;
const norm = (s: string) => s.trim().toLowerCase();

function prioridadCategoria(nombre: string): number {
  const n = norm(nombre);
  if (
    n.includes("carne") ||
    n.includes("parrilla") ||
    n.includes("res") ||
    n.includes("corte")
  ) {
    return 1;
  }
  if (n.includes("hamburguesa") || n.includes("burger")) {
    return 2;
  }
  if (
    n.includes("soda") ||
    n.includes("bebida") ||
    n.includes("refresco") ||
    n.includes("gaseosa") ||
    n.includes("trago") ||
    n.includes("jugo")
  ) {
    return 90;
  }
  return 50;
}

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
              src={p.imagen_url}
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
              src={p.imagen_url}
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

export function CatalogoMenuPanel({
  categorias,
  productos,
  catFiltro,
  onChangeCatFiltro,
  busqueda,
  onChangeBusqueda,
  vista,
  onCambiarVista,
  cantidades,
  borrador,
  onSumar,
  onRestar,
  onEnterBusqueda,
}: {
  categorias: CategoriaComanda[];
  productos: ProductoComanda[];
  catFiltro: string;
  onChangeCatFiltro: (cat: string) => void;
  busqueda: string;
  onChangeBusqueda: (val: string) => void;
  vista: Vista;
  onCambiarVista: () => void;
  cantidades: Map<string, number>;
  borrador: Record<string, number>;
  onSumar: (id: string) => void;
  onRestar: (id: string) => void;
  onEnterBusqueda: () => void;
}) {
  const categoriasOrdenadas = useMemo(() => {
    return [...categorias].sort((a, b) => {
      const pa = prioridadCategoria(a.nombre);
      const pb = prioridadCategoria(b.nombre);
      if (pa !== pb) return pa - pb;
      return a.nombre.localeCompare(b.nombre, "es");
    });
  }, [categorias]);

  const emojiCategoria = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of categoriasOrdenadas) {
      m.set(c.nombre, c.emoji || "🍽️");
    }
    return m;
  }, [categoriasOrdenadas]);

  const productosVisibles = useMemo(() => {
    const q = norm(busqueda);
    return productos
      .filter((p) => p.activo !== false)
      .filter((p) => {
        const okCat = catFiltro === "Todas" || p.categoria === catFiltro;
        return okCat && (!q || p.nombre.toLowerCase().includes(q));
      })
      .sort((a, b) => {
        const pa = prioridadCategoria(a.categoria);
        const pb = prioridadCategoria(b.categoria);
        if (pa !== pb) return pa - pb;
        return a.nombre.localeCompare(b.nombre, "es");
      });
  }, [productos, catFiltro, busqueda]);

  const Tarjeta = vista === "fotos" ? TarjetaFoto : FilaLista;

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="shrink-0 space-y-1.5 border-b border-white/[0.07] p-2">
        <div className="flex gap-1.5">
          <div className="relative min-w-0 flex-1">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-stone-500">
              🔍
            </span>
            <input
              value={busqueda}
              onChange={(e) => onChangeBusqueda(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onEnterBusqueda();
                }
              }}
              enterKeyHint="done"
              placeholder="Buscar… (Enter añade el primero)"
              className="h-9 w-full rounded-xl border border-white/10 bg-stone-950 pl-8 pr-8 text-sm text-white placeholder:text-stone-500 focus:border-amber-400/60 focus:outline-none"
            />
            {busqueda && (
              <button
                type="button"
                onClick={() => onChangeBusqueda("")}
                aria-label="Borrar búsqueda"
                className="absolute right-1 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-xs text-stone-400 active:scale-90"
              >
                ✕
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onCambiarVista}
            aria-label={vista === "fotos" ? "Ver como lista" : "Ver con fotos"}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-stone-950 text-sm text-stone-200 active:scale-90"
          >
            {vista === "fotos" ? "☰" : "▦"}
          </button>
        </div>

        <div className="-mx-2 flex gap-1.5 overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {["Todas", ...categoriasOrdenadas.map((c) => c.nombre)].map((c) => {
            const emoji = c === "Todas" ? "" : emojiCategoria.get(c);
            return (
              <button
                key={c}
                type="button"
                onClick={() => onChangeCatFiltro(c)}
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
                  Boolean(p.controlar_stock) && Number(p.stock_actual ?? 0) <= 0
                }
                onSumar={onSumar}
                onRestar={onRestar}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
