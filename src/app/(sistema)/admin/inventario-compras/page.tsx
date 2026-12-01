import { Suspense } from "react";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  ComprasManager,
  type CompraGastoItem,
  type EmpleadoCorto,
  type ItemMenuCorto,
} from "@/components/ui/ComprasManager";

function obtenerFechaBolivia(date = new Date()): string {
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

async function ComprasContenido() {
  await connection();
  const supabase = await createClient();

  const hoyBo = obtenerFechaBolivia();
  const desdeBo = `${hoyBo}T00:00:00.000-04:00`;
  const hastaBo = `${hoyBo}T23:59:59.999-04:00`;

  const [
    { data: compras, error: errCompras },
    { data: menuItems },
    { data: cobrosHoy },
    { data: perfiles },
  ] = await Promise.all([
    supabase
      .from("compras_gastos")
      .select(
        "id, concepto, categoria_gasto, monto, fecha_compra, menu_item_id, cantidad_sumada, nota",
      )
      .order("fecha_compra", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("menu_items")
      .select("id, nombre, categoria, tipo_item, stock_actual")
      .order("nombre", { ascending: true }),
    supabase
      .from("cobros")
      .select("monto, created_at")
      .gte("created_at", desdeBo)
      .lte("created_at", hastaBo),
    supabase
      .from("profiles")
      .select("id, nombre, username, rol, activo")
      .order("nombre", { ascending: true }),
  ]);

  const ventasHoyBs = Number(
    (cobrosHoy ?? [])
      .reduce((acc, c) => acc + Number(c.monto || 0), 0)
      .toFixed(2),
  );

  const empleados: EmpleadoCorto[] = (perfiles ?? [])
    .filter(
      (p) =>
        String(p.rol || "").toLowerCase() !== "admin" && p.activo !== false,
    )
    .map((p) => ({
      id: String(p.id),
      nombre: String(p.nombre || p.username || "Personal"),
      rol: String(p.rol || "mesero"),
    }));

  return (
    <>
      {errCompras && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          No se pudieron cargar los egresos: {errCompras.message}
        </div>
      )}

      <ComprasManager
        comprasIniciales={(compras ?? []) as CompraGastoItem[]}
        itemsMenu={(menuItems ?? []) as ItemMenuCorto[]}
        empleados={empleados}
        ventasHoyBs={ventasHoyBs}
        fechaHoyBo={hoyBo}
      />
    </>
  );
}

function ComprasSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="h-96 animate-pulse rounded-3xl border border-white/[0.07] bg-stone-900/60 lg:col-span-5" />
      <div className="h-96 animate-pulse rounded-3xl border border-white/[0.07] bg-stone-900/60 lg:col-span-7" />
    </div>
  );
}

export default function InventarioComprasPage() {
  return (
    <main className="min-h-full bg-stone-950 p-4 text-stone-100 sm:p-6 md:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white">
            Compras y egresos
          </h1>
          <p className="mt-1 text-sm text-stone-400 sm:text-base">
            Registra egresos rápidos, si salieron de caja general o de un
            mesero/cajero, y compáralos con las ventas en hora de Bolivia.
          </p>
        </div>

        <Suspense fallback={<ComprasSkeleton />}>
          <ComprasContenido />
        </Suspense>
      </div>
    </main>
  );
}
