"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type OrigenEgresoTipo = "general" | "empleado";

export type CompraGastoInput = {
  concepto: string;
  categoria_gasto: string;
  monto: number;
  fecha_compra: string;
  origen_tipo?: OrigenEgresoTipo;
  empleado_id?: string | null;
  empleado_nombre?: string | null;
  menu_item_id?: string | null;
  cantidad_sumada?: number;
  nota?: string | null;
};

function obtenerFechaBoliviaIso(date = new Date()): string {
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

async function validarAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Sesión no válida. Vuelve a iniciar sesión." as const };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("rol, activo")
    .eq("id", user.id)
    .single();

  if (!profile || !profile.activo || profile.rol !== "admin") {
    return { error: "Solo el administrador puede registrar egresos." as const };
  }

  return { supabase, userId: user.id };
}

export async function registrarCompraGasto(input: CompraGastoInput) {
  const auth = await validarAdmin();
  if ("error" in auth) return { error: auth.error };

  const concepto = input.concepto.trim() || input.categoria_gasto.trim() || "Gasto del día";
  const categoriaGasto = input.categoria_gasto.trim() || concepto;
  const monto = Number(input.monto);
  const cantidadSumada = Math.max(
    0,
    Math.floor(Number(input.cantidad_sumada) || 0),
  );
  const menuItemId = input.menu_item_id || null;
  const origenTipo: OrigenEgresoTipo =
    input.origen_tipo === "empleado" ? "empleado" : "general";
  const empleadoId = origenTipo === "empleado" ? input.empleado_id || null : null;
  const empleadoNombre =
    origenTipo === "empleado" ? (input.empleado_nombre || "").trim() : "";

  if (Number.isNaN(monto) || monto <= 0) {
    return { error: "Ingresa un monto mayor a 0." };
  }

  if (origenTipo === "empleado" && !empleadoId) {
    return { error: "Selecciona a qué mesero/cajero se le pidió el dinero." };
  }

  const partesNota: string[] = [];
  if (origenTipo === "empleado") {
    partesNota.push(
      `[Origen: Empleado${empleadoNombre ? ` - ${empleadoNombre}` : ""}]`,
    );
  } else {
    partesNota.push("[Origen: Caja general / Fondo]");
  }
  if (input.nota?.trim()) {
    partesNota.push(input.nota.trim());
  }

  const fechaCompra = input.fecha_compra || obtenerFechaBoliviaIso();

  const { error: insertError } = await auth.supabase
    .from("compras_gastos")
    .insert({
      concepto,
      categoria_gasto: categoriaGasto,
      monto,
      fecha_compra: fechaCompra,
      menu_item_id: menuItemId,
      cantidad_sumada: menuItemId ? cantidadSumada : 0,
      nota: partesNota.join(" · "),
      creado_por: auth.userId,
    });

  if (insertError) {
    return { error: insertError.message };
  }

  // Registrar también en egresos_caja para trazabilidad en caja y reportes
  const motivoEgreso =
    origenTipo === "empleado"
      ? `${concepto} (Tomado de ${empleadoNombre || "empleado"})`
      : `${concepto} (${categoriaGasto})`;

  await auth.supabase.from("egresos_caja").insert({
    registrado_por: empleadoId || auth.userId,
    motivo: motivoEgreso,
    monto,
  });

  // Si enlazó un ítem por unidad y puso cantidad, suma al stock actual
  if (menuItemId && cantidadSumada > 0) {
    const { data: item } = await auth.supabase
      .from("menu_items")
      .select("stock_actual, controlar_stock")
      .eq("id", menuItemId)
      .single();

    if (item && item.controlar_stock) {
      const nuevoStock = Number(item.stock_actual || 0) + cantidadSumada;
      await auth.supabase
        .from("menu_items")
        .update({
          stock_actual: nuevoStock,
          updated_at: new Date().toISOString(),
        })
        .eq("id", menuItemId);
    }
  }

  revalidatePath("/admin/inventario-compras");
  revalidatePath("/admin/menu");
  revalidatePath("/admin/reportes");
  revalidatePath("/admin/caja");
  revalidatePath("/admin");
  return { success: true };
}

export async function eliminarCompraGasto(id: string) {
  const auth = await validarAdmin();
  if ("error" in auth) return { error: auth.error };

  const { error } = await auth.supabase
    .from("compras_gastos")
    .delete()
    .eq("id", id);

  if (error) return { error: error.message };

  revalidatePath("/admin/inventario-compras");
  revalidatePath("/admin/reportes");
  revalidatePath("/admin/caja");
  revalidatePath("/admin");
  return { success: true };
}