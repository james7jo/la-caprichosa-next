"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type SeleccionPersonalizacion = {
  grupo: string;
  seleccion: string | string[];
  extraBs: number;
};

export type AgregarItemPedidoInput = {
  pedidoId?: string | null;
  mesaId?: string | null;
  clienteNombre?: string | null;
  notas?: string | null;
  menuItemId: string;
  cantidad: number;
  personalizaciones?: SeleccionPersonalizacion[];
  notasItem?: string | null;
  marcarOcupadaAlMandar?: boolean;
};

function refrescarOperacion() {
  revalidatePath("/admin/ventas");
  revalidatePath("/admin/reportes");
  revalidatePath("/admin/menu");
  revalidatePath("/meseros");
  revalidatePath("/meseros/mesas");
  revalidatePath("/meseros/mi-rendicion");
  revalidatePath("/caja");
  revalidatePath("/caja/ventas");
  revalidatePath("/admin");
}

function inferirLineaNegocio(categoria: string): "parrilla" | "hamburguesas" {
  const c = categoria.trim().toLowerCase();
  if (
    c.includes("hamburg") ||
    c.includes("burger") ||
    c.includes("rápida") ||
    c.includes("rapida")
  ) {
    return "hamburguesas";
  }
  return "parrilla";
}

async function obtenerUsuarioActual() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sesión no válida." as const };

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, nombre, rol, activo")
    .eq("id", user.id)
    .single();

  if (!profile || !profile.activo) {
    return { error: "Usuario inactivo o sin perfil." as const };
  }

  return {
    supabase,
    userId: user.id,
    nombre: profile.nombre || user.email || "Operador",
    rol: profile.rol || "mesero",
  };
}

function usuarioAsumioRelevoEnNotas(
  notas: string | null | undefined,
  nombreUsuario: string,
): boolean {
  const texto = String(notas || "").toLowerCase();
  const nombreNorm = nombreUsuario.trim().toLowerCase();
  if (!texto || !nombreNorm) return false;
  return (
    texto.includes("[relevo") &&
    (texto.includes(`asumió: ${nombreNorm}`) ||
      texto.includes(`asumio: ${nombreNorm}`) ||
      texto.includes(nombreNorm))
  );
}

async function verificarPermisoPedidoAjeno(
  supabase: Awaited<ReturnType<typeof createClient>>,
  pedidoId: string,
  userId: string,
  nombreUsuario: string,
  rol: string,
) {
  if (["admin", "cajera", "cajero"].includes(String(rol).toLowerCase())) {
    return { ok: true as const };
  }

  const { data: pedido } = await supabase
    .from("pedidos")
    .select("id, mesero_id, mesa_id, notas")
    .eq("id", pedidoId)
    .maybeSingle();

  if (!pedido) return { ok: true as const };

  if (!pedido.mesero_id || String(pedido.mesero_id) === String(userId)) {
    return { ok: true as const };
  }

  if (pedido.mesa_id) {
    const { data: mesa } = await supabase
      .from("mesas")
      .select("mesero_actual_id")
      .eq("id", pedido.mesa_id)
      .maybeSingle();
    if (
      mesa?.mesero_actual_id &&
      String(mesa.mesero_actual_id) === String(userId)
    ) {
      return { ok: true as const };
    }
  }

  if (usuarioAsumioRelevoEnNotas(pedido.notas, nombreUsuario)) {
    return { ok: true as const };
  }

  return {
    ok: false as const,
    error:
      "Este pedido pertenece a otro operador. Confirma el relevo para operarlo.",
  };
}

async function recalcularTotalPedido(
  supabase: Awaited<ReturnType<typeof createClient>>,
  pedidoId: string | null,
) {
  if (!pedidoId) return 0;

  const { data: detalles } = await supabase
    .from("detalle_pedidos")
    .select("subtotal")
    .eq("pedido_id", pedidoId);

  const nuevoTotal = (detalles ?? []).reduce(
    (acc, d) => acc + Number(d.subtotal || 0),
    0,
  );

  await supabase
    .from("pedidos")
    .update({ total: nuevoTotal, updated_at: new Date().toISOString() })
    .eq("id", pedidoId);

  return nuevoTotal;
}

export async function asumirRelevoMesa(
  mesaId: string,
  motivo?: string | null,
) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const motivoLimpio = String(motivo || "").trim();
  if (!motivoLimpio) {
    return {
      error:
        "Escribe el motivo del relevo (ej. compañero se ausentó, cliente apurado).",
    };
  }

  const { data: mesa, error: mesaErr } = await auth.supabase
    .from("mesas")
    .select("id, mesero_actual_id, unida_con_id")
    .eq("id", mesaId)
    .single();

  if (mesaErr || !mesa) {
    return { error: "Mesa no encontrada." };
  }

  const cabezaId = mesa.unida_con_id || mesa.id;

  const { data: pedido } = await auth.supabase
    .from("pedidos")
    .select("id, mesero_id, notas")
    .eq("mesa_id", cabezaId)
    .in("estado", ["abierto", "en_cocina", "por_cobrar"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const duenoAnteriorId = mesa.mesero_actual_id || pedido?.mesero_id || null;
  let nombreAnterior = "Operador anterior";

  if (duenoAnteriorId) {
    const { data: profAnt } = await auth.supabase
      .from("profiles")
      .select("nombre")
      .eq("id", duenoAnteriorId)
      .maybeSingle();
    if (profAnt?.nombre) nombreAnterior = profAnt.nombre;
  }

  const ahoraIso = new Date().toISOString();

  if (pedido) {
    const notasActuales = pedido.notas ? String(pedido.notas).trim() : "";
    const registroRelevo = `[RELEVO DE MESA] Atendía: ${nombreAnterior} · Relevo asumido por: ${auth.nombre} · Motivo: ${motivoLimpio}`;
    const notasFinales = [notasActuales, registroRelevo]
      .filter(Boolean)
      .join(" | ");

    const { error: updPed } = await auth.supabase
      .from("pedidos")
      .update({
        notas: notasFinales,
        updated_at: ahoraIso,
      })
      .eq("id", pedido.id);

    if (updPed) return { error: updPed.message };
  }

  await auth.supabase
    .from("mesas")
    .update({
      estado: "ocupada",
      mesero_actual_id: auth.userId,
      updated_at: ahoraIso,
    })
    .eq("unida_con_id", cabezaId);

  const { error: updMesa } = await auth.supabase
    .from("mesas")
    .update({
      estado: "ocupada",
      mesero_actual_id: auth.userId,
      updated_at: ahoraIso,
    })
    .eq("id", cabezaId);

  if (updMesa) return { error: updMesa.message };

  refrescarOperacion();
  return { success: true };
}

export async function recuperarMesaOriginal(mesaId: string) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const { data: mesa, error: mesaErr } = await auth.supabase
    .from("mesas")
    .select("id, mesero_actual_id, unida_con_id, estado")
    .eq("id", mesaId)
    .single();

  if (mesaErr || !mesa) {
    return { error: "Mesa no encontrada." };
  }

  const cabezaId = mesa.unida_con_id || mesa.id;

  const { data: pedido } = await auth.supabase
    .from("pedidos")
    .select("id, mesero_id, notas")
    .eq("mesa_id", cabezaId)
    .in("estado", ["abierto", "en_cocina", "por_cobrar"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const ahoraIso = new Date().toISOString();

  if (pedido) {
    const notasActuales = pedido.notas ? String(pedido.notas).trim() : "";
    const registroRecupero = `[RECUPERO DE MESA] Recuperada por: ${auth.nombre}`;
    const notasFinales = [notasActuales, registroRecupero]
      .filter(Boolean)
      .join(" | ");

    const { error: updPed } = await auth.supabase
      .from("pedidos")
      .update({
        notas: notasFinales,
        updated_at: ahoraIso,
      })
      .eq("id", pedido.id);

    if (updPed) return { error: updPed.message };
  }

  await auth.supabase
    .from("mesas")
    .update({
      estado: "ocupada",
      mesero_actual_id: auth.userId,
      updated_at: ahoraIso,
    })
    .eq("unida_con_id", cabezaId);

  const { error: updMesa } = await auth.supabase
    .from("mesas")
    .update({
      estado: "ocupada",
      mesero_actual_id: auth.userId,
      updated_at: ahoraIso,
    })
    .eq("id", cabezaId);

  if (updMesa) return { error: updMesa.message };

  refrescarOperacion();
  return { success: true };
}

export async function crearMesa(input: {
  numero: number;
  nombre?: string;
  zona: string;
  capacidad: number;
  habilitada?: boolean;
  soloFinDeSemana?: boolean;
  posX?: number;
  posY?: number;
}) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const numero = Math.floor(Number(input.numero));
  const capacidad = Math.max(1, Math.floor(Number(input.capacidad) || 4));
  const zona = input.zona.trim() || "Salón Principal";
  const nombre = input.nombre?.trim() || `Mesa ${numero}`;

  if (!Number.isFinite(numero) || numero <= 0) {
    return { error: "Ingresa un número de mesa válido." };
  }

  const { error } = await auth.supabase.from("mesas").insert({
    numero,
    nombre,
    zona,
    capacidad,
    estado: "disponible",
    habilitada: input.habilitada ?? true,
    solo_fin_de_semana: input.soloFinDeSemana ?? false,
    pos_x: input.posX ?? 50,
    pos_y: input.posY ?? 50,
  });

  if (error) return { error: error.message };
  refrescarOperacion();
  return { success: true };
}

export async function guardarPosicionMesa(
  mesaId: string,
  posX: number,
  posY: number,
) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const x = Math.min(90, Math.max(8, Math.round(Number(posX) || 50)));
  const y = Math.min(88, Math.max(10, Math.round(Number(posY) || 50)));

  const { error } = await auth.supabase
    .from("mesas")
    .update({ pos_x: x, pos_y: y, updated_at: new Date().toISOString() })
    .eq("id", mesaId);

  if (error) return { error: error.message };
  refrescarOperacion();
  return { success: true };
}

export async function editarMesa(
  mesaId: string,
  input: {
    numero: number;
    nombre: string;
    zona: string;
    capacidad: number;
    habilitada: boolean;
    soloFinDeSemana: boolean;
  },
) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const numero = Math.floor(Number(input.numero));
  if (!Number.isFinite(numero) || numero <= 0) {
    return { error: "Número de mesa inválido." };
  }

  const { error } = await auth.supabase
    .from("mesas")
    .update({
      numero,
      nombre: input.nombre.trim() || `Mesa ${numero}`,
      zona: input.zona.trim() || "Salón Principal",
      capacidad: Math.max(1, Math.floor(Number(input.capacidad) || 4)),
      habilitada: Boolean(input.habilitada),
      solo_fin_de_semana: Boolean(input.soloFinDeSemana),
      updated_at: new Date().toISOString(),
    })
    .eq("id", mesaId);

  if (error) return { error: error.message };
  refrescarOperacion();
  return { success: true };
}

export async function eliminarMesa(mesaId: string) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const { data: mesa } = await auth.supabase
    .from("mesas")
    .select("estado")
    .eq("id", mesaId)
    .single();

  if (mesa?.estado === "ocupada") {
    return { error: "No puedes eliminar una mesa ocupada con pedido activo." };
  }

  const { error } = await auth.supabase.from("mesas").delete().eq("id", mesaId);
  if (error) return { error: error.message };
  refrescarOperacion();
  return { success: true };
}

export async function toggleHabilitarMesa(mesaId: string, habilitada: boolean) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const { error } = await auth.supabase
    .from("mesas")
    .update({
      habilitada,
      updated_at: new Date().toISOString(),
    })
    .eq("id", mesaId);

  if (error) return { error: error.message };
  refrescarOperacion();
  return { success: true };
}

export async function toggleZonaHabilitada(zona: string, habilitada: boolean) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const { error } = await auth.supabase
    .from("mesas")
    .update({ habilitada, updated_at: new Date().toISOString() })
    .eq("zona", zona);

  if (error) return { error: error.message };
  refrescarOperacion();
  return { success: true };
}

export async function marcarMesaLimpia(mesaId: string) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const ahoraIso = new Date().toISOString();

  await auth.supabase
    .from("mesas")
    .update({
      estado: "disponible",
      mesero_actual_id: null,
      unida_con_id: null,
      updated_at: ahoraIso,
    })
    .eq("unida_con_id", mesaId);

  const { error } = await auth.supabase
    .from("mesas")
    .update({
      estado: "disponible",
      mesero_actual_id: null,
      unida_con_id: null,
      updated_at: ahoraIso,
    })
    .eq("id", mesaId);

  if (error) return { error: error.message };
  refrescarOperacion();
  return { success: true };
}

export async function liberarMesaDisponible(mesaId: string) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const { data: pedidoActivo } = await auth.supabase
    .from("pedidos")
    .select("id")
    .eq("mesa_id", mesaId)
    .in("estado", ["abierto", "en_cocina", "por_cobrar"])
    .limit(1)
    .maybeSingle();

  if (pedidoActivo) {
    return {
      error: "Esta mesa tiene un pedido activo; cóbralo o ciérralo primero.",
    };
  }

  const ahoraIso = new Date().toISOString();

  await auth.supabase
    .from("mesas")
    .update({
      unida_con_id: null,
      estado: "disponible",
      mesero_actual_id: null,
      updated_at: ahoraIso,
    })
    .eq("unida_con_id", mesaId);

  const { error } = await auth.supabase
    .from("mesas")
    .update({
      unida_con_id: null,
      estado: "disponible",
      mesero_actual_id: null,
      updated_at: ahoraIso,
    })
    .eq("id", mesaId);

  if (error) return { error: error.message };
  refrescarOperacion();
  return { success: true };
}

export { liberarMesaDisponible as liberarMesaSinConsumo };

export async function marcarMesaOcupadaPorComanda(mesaId: string) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const ahoraIso = new Date().toISOString();

  await auth.supabase
    .from("mesas")
    .update({
      estado: "ocupada",
      mesero_actual_id: auth.userId,
      updated_at: ahoraIso,
    })
    .eq("unida_con_id", mesaId);

  const { error } = await auth.supabase
    .from("mesas")
    .update({
      estado: "ocupada",
      mesero_actual_id: auth.userId,
      updated_at: ahoraIso,
    })
    .eq("id", mesaId);

  if (error) return { error: error.message };
  refrescarOperacion();
  return { success: true };
}

export async function unirMesas(
  mesaPrincipalId: string,
  mesaSecundariaId: string,
) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  if (mesaPrincipalId === mesaSecundariaId) {
    return { error: "Elige otra mesa distinta para unir." };
  }

  const { data: mesasData, error: readErr } = await auth.supabase
    .from("mesas")
    .select("id, estado, habilitada, mesero_actual_id, unida_con_id")
    .in("id", [mesaPrincipalId, mesaSecundariaId]);

  if (readErr || !mesasData || mesasData.length < 2) {
    return { error: "No se encontraron ambas mesas." };
  }

  const prin = mesasData.find((m) => m.id === mesaPrincipalId);
  const sec = mesasData.find((m) => m.id === mesaSecundariaId);

  if (!prin || !prin.habilitada) {
    return { error: "La mesa principal no está habilitada." };
  }
  if (!sec || !sec.habilitada) {
    return { error: "La mesa secundaria no está habilitada." };
  }
  if (sec.estado === "sucia" || sec.unida_con_id) {
    return { error: "La mesa secundaria está sucia o ya unida." };
  }

  const cabezaRealId = prin.unida_con_id ?? prin.id;
  const meseroId = prin.mesero_actual_id ?? auth.userId;

  const { error: updPrincipal } = await auth.supabase
    .from("mesas")
    .update({
      mesero_actual_id: meseroId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", cabezaRealId);

  if (updPrincipal) return { error: updPrincipal.message };

  const { error: updSec } = await auth.supabase
    .from("mesas")
    .update({
      unida_con_id: cabezaRealId,
      mesero_actual_id: meseroId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", mesaSecundariaId);

  if (updSec) return { error: updSec.message };

  refrescarOperacion();
  return { success: true, cabezaId: cabezaRealId };
}

export async function separarMesas(mesaPrincipalId: string) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const { data: unidas } = await auth.supabase
    .from("mesas")
    .select("id, estado")
    .eq("unida_con_id", mesaPrincipalId);

  if (unidas && unidas.length > 0) {
    const ids = unidas.map((u) => u.id);
    await auth.supabase
      .from("mesas")
      .update({
        unida_con_id: null,
        estado: "disponible",
        mesero_actual_id: null,
        updated_at: new Date().toISOString(),
      })
      .in("id", ids);
  }

  const { data: pedidoActivo } = await auth.supabase
    .from("pedidos")
    .select("id")
    .eq("mesa_id", mesaPrincipalId)
    .in("estado", ["abierto", "en_cocina", "por_cobrar"])
    .limit(1)
    .maybeSingle();

  if (!pedidoActivo) {
    await auth.supabase
      .from("mesas")
      .update({
        unida_con_id: null,
        estado: "disponible",
        mesero_actual_id: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", mesaPrincipalId);
  }

  refrescarOperacion();
  return { success: true };
}

export async function cambiarMesaPedido(
  pedidoId: string,
  nuevaMesaId: string,
  motivo?: string | null,
) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const { data: pedido, error: pedErr } = await auth.supabase
    .from("pedidos")
    .select("id, mesa_id, mesero_id, estado, notas")
    .eq("id", pedidoId)
    .single();

  if (pedErr || !pedido) {
    return { error: "Pedido no encontrado." };
  }

  if (["pagado", "cancelado", "entregado"].includes(String(pedido.estado))) {
    return { error: "No puedes cambiar de mesa un pedido ya cerrado." };
  }

  const perm = await verificarPermisoPedidoAjeno(
    auth.supabase,
    pedido.id,
    auth.userId,
    auth.nombre,
    auth.rol,
  );
  if (!perm.ok) return { error: perm.error };

  const mesaOrigenId = pedido.mesa_id ?? null;
  if (!mesaOrigenId) {
    return { error: "Este pedido no está asignado a una mesa de salón." };
  }

  if (mesaOrigenId === nuevaMesaId) {
    return { error: "El pedido ya se encuentra en esa misma mesa." };
  }

  const { data: mesaDestino, error: destErr } = await auth.supabase
    .from("mesas")
    .select("id, numero, nombre, zona, estado, habilitada, unida_con_id")
    .eq("id", nuevaMesaId)
    .single();

  if (destErr || !mesaDestino) {
    return { error: "La mesa destino no existe." };
  }

  if (!mesaDestino.habilitada) {
    return { error: "La mesa destino no está habilitada." };
  }

  if (mesaDestino.estado === "sucia") {
    return {
      error:
        "La mesa destino está marcada como sucia; debe limpiarse antes de ocuparla.",
    };
  }

  const cabezaDestinoId = mesaDestino.unida_con_id || mesaDestino.id;

  const { data: pedidoEnDestino } = await auth.supabase
    .from("pedidos")
    .select("id")
    .eq("mesa_id", cabezaDestinoId)
    .in("estado", ["abierto", "en_cocina", "por_cobrar"])
    .neq("id", pedido.id)
    .limit(1)
    .maybeSingle();

  if (pedidoEnDestino) {
    return {
      error:
        "La mesa destino ya tiene un pedido activo; elige otra mesa disponible.",
    };
  }

  const { data: mesasInvolucradas } = await auth.supabase
    .from("mesas")
    .select("id, numero, nombre")
    .in("id", [mesaOrigenId, cabezaDestinoId]);

  const origenInfo = mesasInvolucradas?.find((m) => m.id === mesaOrigenId);
  const destinoInfo = mesasInvolucradas?.find((m) => m.id === cabezaDestinoId);

  const etiquetaOrigen =
    origenInfo?.nombre ||
    (origenInfo?.numero ? `Mesa ${origenInfo.numero}` : "Mesa anterior");
  const etiquetaDestino =
    destinoInfo?.nombre ||
    mesaDestino.nombre ||
    `Mesa ${mesaDestino.numero}`;

  const ahoraIso = new Date().toISOString();
  const meseroAsignado = pedido.mesero_id || auth.userId;
  const motivoLimpio = String(motivo || "").trim();

  const marcaCambio = `[CAMBIO DE MESA] ${etiquetaOrigen} → ${etiquetaDestino} · Por: ${auth.nombre}${
    motivoLimpio ? ` · Motivo: ${motivoLimpio}` : ""
  }`;
  const notasActualizadas = [pedido.notas?.trim(), marcaCambio]
    .filter(Boolean)
    .join(" | ");

  const { error: updPed } = await auth.supabase
    .from("pedidos")
    .update({
      mesa_id: cabezaDestinoId,
      notas: notasActualizadas,
      updated_at: ahoraIso,
    })
    .eq("id", pedido.id);

  if (updPed) return { error: updPed.message };

  await auth.supabase
    .from("mesas")
    .update({
      estado: "ocupada",
      mesero_actual_id: meseroAsignado,
      updated_at: ahoraIso,
    })
    .eq("unida_con_id", cabezaDestinoId);

  const { error: updDest } = await auth.supabase
    .from("mesas")
    .update({
      estado: "ocupada",
      mesero_actual_id: meseroAsignado,
      updated_at: ahoraIso,
    })
    .eq("id", cabezaDestinoId);

  if (updDest) return { error: updDest.message };

  const { data: otroPedidoEnOrigen } = await auth.supabase
    .from("pedidos")
    .select("id")
    .eq("mesa_id", mesaOrigenId)
    .in("estado", ["abierto", "en_cocina", "por_cobrar"])
    .limit(1)
    .maybeSingle();

  if (!otroPedidoEnOrigen) {
    await auth.supabase
      .from("mesas")
      .update({
        estado: "disponible",
        mesero_actual_id: null,
        unida_con_id: null,
        updated_at: ahoraIso,
      })
      .eq("unida_con_id", mesaOrigenId);

    await auth.supabase
      .from("mesas")
      .update({
        estado: "disponible",
        mesero_actual_id: null,
        unida_con_id: null,
        updated_at: ahoraIso,
      })
      .eq("id", mesaOrigenId);
  }

  refrescarOperacion();
  return {
    success: true,
    nuevaMesaId: cabezaDestinoId,
    etiquetaOrigen,
    etiquetaDestino,
  };
}

export async function agregarItemAPedido(input: AgregarItemPedidoInput) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const cantidad = Math.max(1, Math.floor(Number(input.cantidad) || 1));

  const { data: itemMenu, error: itemErr } = await auth.supabase
    .from("menu_items")
    .select(
      "id, nombre, categoria, tipo_item, precio_base, stock_actual, controlar_stock, activo",
    )
    .eq("id", input.menuItemId)
    .single();

  if (itemErr || !itemMenu) {
    return { error: "Producto del menú no encontrado." };
  }

  if (itemMenu.controlar_stock && itemMenu.stock_actual < cantidad) {
    return {
      error: `Stock insuficiente para "${itemMenu.nombre}" (disponible: ${itemMenu.stock_actual}).`,
    };
  }

  let pedidoId = input.pedidoId ?? null;

  if (!pedidoId && input.mesaId) {
    const { data: pedidoExistente } = await auth.supabase
      .from("pedidos")
      .select("id")
      .eq("mesa_id", input.mesaId)
      .in("estado", ["abierto", "en_cocina", "por_cobrar"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pedidoExistente) {
      pedidoId = pedidoExistente.id;
    }
  }

  if (pedidoId) {
    const perm = await verificarPermisoPedidoAjeno(
      auth.supabase,
      pedidoId,
      auth.userId,
      auth.nombre,
      auth.rol,
    );
    if (!perm.ok) return { error: perm.error };
  }

  if (!pedidoId) {
    const { data: nuevoPedido, error: pedErr } = await auth.supabase
      .from("pedidos")
      .insert({
        origen: input.mesaId ? "salon" : "llevar",
        estado: "abierto",
        mesa_id: input.mesaId ?? null,
        mesero_id: auth.userId,
        cliente_nombre: input.clienteNombre?.trim() || null,
        notas: input.notas?.trim() || null,
        total: 0,
      })
      .select("id")
      .single();

    if (pedErr || !nuevoPedido) {
      return { error: pedErr?.message ?? "No se pudo abrir el pedido." };
    }
    pedidoId = nuevoPedido.id;
  }

  const extrasTotal = (input.personalizaciones ?? []).reduce(
    (acc, p) => acc + (Number(p.extraBs) || 0),
    0,
  );
  const precioUnitario = Number(itemMenu.precio_base) + extrasTotal;
  const subtotal = precioUnitario * cantidad;

  const notaConAutor = [
    `[Pedido por: ${auth.nombre}]`,
    input.notasItem?.trim() || null,
  ]
    .filter(Boolean)
    .join(" · ");

  const { error: detErr } = await auth.supabase.from("detalle_pedidos").insert({
    pedido_id: pedidoId,
    menu_item_id: itemMenu.id,
    nombre_item: itemMenu.nombre,
    linea_negocio: inferirLineaNegocio(itemMenu.categoria),
    cantidad,
    precio_unitario: precioUnitario,
    subtotal,
    notas_item: notaConAutor,
    personalizacion_json: input.personalizaciones ?? [],
  });

  if (detErr) return { error: detErr.message };

  if (itemMenu.controlar_stock) {
    const nuevoStock = Math.max(0, Number(itemMenu.stock_actual) - cantidad);
    await auth.supabase
      .from("menu_items")
      .update({ stock_actual: nuevoStock, updated_at: new Date().toISOString() })
      .eq("id", itemMenu.id);
  }

  await recalcularTotalPedido(auth.supabase, pedidoId);

  if (input.mesaId && input.marcarOcupadaAlMandar) {
    await auth.supabase
      .from("mesas")
      .update({
        estado: "ocupada",
        mesero_actual_id: auth.userId,
        updated_at: new Date().toISOString(),
      })
      .eq("unida_con_id", input.mesaId);

    await auth.supabase
      .from("mesas")
      .update({
        estado: "ocupada",
        mesero_actual_id: auth.userId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.mesaId);
  }

  refrescarOperacion();
  return { success: true, pedidoId };
}

export async function actualizarMeseroPedido(
  pedidoId: string,
  nuevoMeseroId: string,
) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  if (!["admin", "cajera", "cajero"].includes(String(auth.rol).toLowerCase())) {
    return {
      error: "Solo administración o caja pueden reasignar el responsable.",
    };
  }

  const { data: pedido, error: pedErr } = await auth.supabase
    .from("pedidos")
    .select("id, mesa_id, estado")
    .eq("id", pedidoId)
    .single();

  if (pedErr || !pedido) return { error: "Pedido no encontrado." };
  if (pedido.estado === "pagado" || pedido.estado === "cancelado") {
    return { error: "No puedes cambiar el responsable de un pedido cerrado." };
  }

  const { error: updPed } = await auth.supabase
    .from("pedidos")
    .update({
      mesero_id: nuevoMeseroId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", pedidoId);

  if (updPed) return { error: updPed.message };

  if (pedido.mesa_id) {
    await auth.supabase
      .from("mesas")
      .update({
        mesero_actual_id: nuevoMeseroId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", pedido.mesa_id);
  }

  refrescarOperacion();
  return { success: true };
}

export async function eliminarItemPedido(detalleId: string) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const { data: det, error: detErr } = await auth.supabase
    .from("detalle_pedidos")
    .select("id, pedido_id, menu_item_id, cantidad")
    .eq("id", detalleId)
    .single();

  if (detErr || !det) return { error: "Ítem del pedido no encontrado." };

  const perm = await verificarPermisoPedidoAjeno(
    auth.supabase,
    det.pedido_id,
    auth.userId,
    auth.nombre,
    auth.rol,
  );
  if (!perm.ok) return { error: perm.error };

  const { data: pedido } = await auth.supabase
    .from("pedidos")
    .select("id, estado")
    .eq("id", det.pedido_id)
    .single();

  if (!pedido || pedido.estado === "pagado" || pedido.estado === "cancelado") {
    return { error: "No se pueden quitar ítems de un pedido cerrado." };
  }

  if (det.menu_item_id) {
    const { data: itemMenu } = await auth.supabase
      .from("menu_items")
      .select("id, stock_actual, controlar_stock")
      .eq("id", det.menu_item_id)
      .maybeSingle();

    if (itemMenu?.controlar_stock) {
      await auth.supabase
        .from("menu_items")
        .update({
          stock_actual:
            Number(itemMenu.stock_actual || 0) + Number(det.cantidad || 1),
          updated_at: new Date().toISOString(),
        })
        .eq("id", itemMenu.id);
    }
  }

  const { error: delErr } = await auth.supabase
    .from("detalle_pedidos")
    .delete()
    .eq("id", detalleId);

  if (delErr) return { error: delErr.message };

  await recalcularTotalPedido(auth.supabase, det.pedido_id);
  refrescarOperacion();
  return { success: true };
}

export async function cambiarItemPedido(input: {
  detalleId: string;
  nuevoMenuItemId: string;
  cantidad?: number;
  personalizaciones?: SeleccionPersonalizacion[];
  notasItem?: string | null;
}) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const { data: detActual, error: detErr } = await auth.supabase
    .from("detalle_pedidos")
    .select("id, pedido_id, menu_item_id, cantidad, notas_item")
    .eq("id", input.detalleId)
    .single();

  if (detErr || !detActual) return { error: "Ítem actual no encontrado." };

  const perm = await verificarPermisoPedidoAjeno(
    auth.supabase,
    detActual.pedido_id,
    auth.userId,
    auth.nombre,
    auth.rol,
  );
  if (!perm.ok) return { error: perm.error };

  const { data: pedido } = await auth.supabase
    .from("pedidos")
    .select("id, estado")
    .eq("id", detActual.pedido_id)
    .single();

  if (!pedido || pedido.estado === "pagado" || pedido.estado === "cancelado") {
    return { error: "No se pueden modificar ítems de un pedido cerrado." };
  }

  const cantidadNueva = Math.max(
    1,
    Math.floor(Number(input.cantidad ?? detActual.cantidad) || 1),
  );

  const { data: nuevoItemMenu, error: menuErr } = await auth.supabase
    .from("menu_items")
    .select(
      "id, nombre, categoria, precio_base, stock_actual, controlar_stock, activo",
    )
    .eq("id", input.nuevoMenuItemId)
    .single();

  if (menuErr || !nuevoItemMenu) {
    return { error: "Producto de reemplazo no encontrado." };
  }

  if (detActual.menu_item_id) {
    const { data: anteriorMenu } = await auth.supabase
      .from("menu_items")
      .select("id, stock_actual, controlar_stock")
      .eq("id", detActual.menu_item_id)
      .maybeSingle();

    if (anteriorMenu?.controlar_stock) {
      await auth.supabase
        .from("menu_items")
        .update({
          stock_actual:
            Number(anteriorMenu.stock_actual || 0) +
            Number(detActual.cantidad || 1),
          updated_at: new Date().toISOString(),
        })
        .eq("id", anteriorMenu.id);
    }
  }

  const { data: frescuraNuevo } = await auth.supabase
    .from("menu_items")
    .select("id, stock_actual, controlar_stock")
    .eq("id", nuevoItemMenu.id)
    .single();

  if (frescuraNuevo?.controlar_stock) {
    if (Number(frescuraNuevo.stock_actual || 0) < cantidadNueva) {
      return {
        error: `Stock insuficiente para "${nuevoItemMenu.nombre}" (disponible: ${frescuraNuevo.stock_actual}).`,
      };
    }
    await auth.supabase
      .from("menu_items")
      .update({
        stock_actual: Math.max(
          0,
          Number(frescuraNuevo.stock_actual || 0) - cantidadNueva,
        ),
        updated_at: new Date().toISOString(),
      })
      .eq("id", nuevoItemMenu.id);
  }

  const extrasTotal = (input.personalizaciones ?? []).reduce(
    (acc, p) => acc + (Number(p.extraBs) || 0),
    0,
  );
  const precioUnitario = Number(nuevoItemMenu.precio_base) + extrasTotal;
  const subtotal = precioUnitario * cantidadNueva;

  const { error: updDet } = await auth.supabase
    .from("detalle_pedidos")
    .update({
      menu_item_id: nuevoItemMenu.id,
      nombre_item: nuevoItemMenu.nombre,
      linea_negocio: inferirLineaNegocio(nuevoItemMenu.categoria),
      cantidad: cantidadNueva,
      precio_unitario: precioUnitario,
      subtotal,
      notas_item:
        input.notasItem !== undefined
          ? input.notasItem?.trim() || null
          : detActual.notas_item,
      personalizacion_json: input.personalizaciones ?? [],
    })
    .eq("id", detActual.id);

  if (updDet) return { error: updDet.message };

  await recalcularTotalPedido(auth.supabase, detActual.pedido_id);
  refrescarOperacion();
  return { success: true };
}

export async function cobrarPedido(
  pedidoId: string,
  metodo: "efectivo" | "qr" | "transferencia" | "tarjeta",
  propina: number = 0,
) {
  const auth = await obtenerUsuarioActual();
  if ("error" in auth) return { error: auth.error };

  const { data: pedido, error: pedErr } = await auth.supabase
    .from("pedidos")
    .select("id, mesa_id, mesero_id, total, estado")
    .eq("id", pedidoId)
    .single();

  if (pedErr || !pedido) {
    return { error: "Pedido no encontrado." };
  }

  const monto = Number(pedido.total || 0);
  const propinaLimpia = Math.max(0, Number(propina) || 0);
  const validaCaja = ["admin", "cajera", "cajero"].includes(
    String(auth.rol).toLowerCase(),
  );

  const { error: cobroErr } = await auth.supabase.from("cobros").insert({
    pedido_id: pedido.id,
    mesero_id: pedido.mesero_id ?? auth.userId,
    registrado_por: auth.userId,
    metodo,
    monto,
    propina: propinaLimpia,
    validado_en_caja: validaCaja,
    validado_por: validaCaja ? auth.userId : null,
    validado_en: validaCaja ? new Date().toISOString() : null,
  });

  if (cobroErr) return { error: cobroErr.message };

  const { error: updPedErr } = await auth.supabase
    .from("pedidos")
    .update({ estado: "pagado", updated_at: new Date().toISOString() })
    .eq("id", pedido.id);

  if (updPedErr) return { error: updPedErr.message };

  const ahoraIso = new Date().toISOString();

  if (pedido.mesa_id) {
    await auth.supabase
      .from("mesas")
      .update({
        unida_con_id: null,
        estado: "sucia",
        updated_at: ahoraIso,
      })
      .eq("unida_con_id", pedido.mesa_id);

    await auth.supabase
      .from("mesas")
      .update({
        estado: "sucia",
        updated_at: ahoraIso,
      })
      .eq("id", pedido.mesa_id);
  }

  refrescarOperacion();
  return { success: true };
}