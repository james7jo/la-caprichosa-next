"use server";

import { revalidatePath } from "next/cache";
import { createClient as createSupabaseJsClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

export type MetodoPagoCaja =
  | "efectivo"
  | "qr"
  | "transferencia"
  | "tarjeta"
  | "mixto";

export type PartePagoMixtoInput = {
  metodo: "efectivo" | "qr" | "transferencia" | "tarjeta";
  monto: number;
};

const DOMINIO_INTERNO = "restaurante.local";

function limpiarUsername(username: string) {
  return username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
}

function getAdminSupabase() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    throw new Error("Falta SUPABASE_SERVICE_ROLE_KEY en .env.local.");
  }
  return createSupabaseJsClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    serviceRoleKey,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

async function resolverCobradorAutorizado(input: {
  cobradorId?: string | null;
  usernameCobrador?: string | null;
}) {
  const supabase = await createClient();
  const {
    data: { user: sesionUser },
  } = await supabase.auth.getUser();

  let dbAdmin: ReturnType<typeof getAdminSupabase> | null = null;
  try {
    dbAdmin = getAdminSupabase();
  } catch {
    dbAdmin = null;
  }

  const dbConsulta = dbAdmin ?? supabase;

  let perfilObjetivo: {
    id: string;
    nombre: string | null;
    username: string | null;
    rol: string | null;
    activo?: boolean | null;
  } | null = null;

  const idObjetivo = String(input.cobradorId || sesionUser?.id || "").trim();

  if (idObjetivo) {
    const { data, error: errById } = await dbConsulta
      .from("profiles")
      .select("id, nombre, username, rol, activo")
      .eq("id", idObjetivo)
      .maybeSingle();

    if (errById) {
      return {
        error: `Error consultando perfil: ${errById.message}` as const,
      };
    }
    perfilObjetivo = data;
  }

  if (!perfilObjetivo && input.usernameCobrador) {
    const usernameLimpio = limpiarUsername(input.usernameCobrador);
    if (usernameLimpio) {
      const { data, error: errByUser } = await dbConsulta
        .from("profiles")
        .select("id, nombre, username, rol, activo")
        .ilike("username", usernameLimpio)
        .maybeSingle();

      if (errByUser) {
        return {
          error: `Error consultando perfil por usuario: ${errByUser.message}` as const,
        };
      }
      perfilObjetivo = data;
    }
  }

  if (!perfilObjetivo && sesionUser) {
    const emailUser = sesionUser.email || "";
    const prefijo = emailUser.endsWith(`@${DOMINIO_INTERNO}`)
      ? limpiarUsername(emailUser.replace(`@${DOMINIO_INTERNO}`, ""))
      : "";

    if (prefijo) {
      const { data } = await dbConsulta
        .from("profiles")
        .select("id, nombre, username, rol, activo")
        .ilike("username", prefijo)
        .maybeSingle();
      perfilObjetivo = data;
    }
  }

  if (!perfilObjetivo) {
    return {
      error:
        "No se encontró el perfil del usuario que realiza el cobro." as const,
    };
  }

  if (perfilObjetivo.activo === false) {
    return {
      error: `El usuario ${perfilObjetivo.nombre || perfilObjetivo.id} está marcado como inactivo.` as const,
    };
  }

  const rol = String(perfilObjetivo.rol || "mesero");
  if (rol !== "admin" && rol !== "cajera" && rol !== "mesero") {
    return { error: "Rol no autorizado para cobrar." as const };
  }

  return {
    db: dbAdmin ?? supabase,
    cobradorId: perfilObjetivo.id,
    cobradorNombre: perfilObjetivo.nombre || "Operador",
    rol,
  };
}

function revalidarCajaYOperacion() {
  revalidatePath("/caja");
  revalidatePath("/caja/ventas");
  revalidatePath("/caja/cobros-rendiciones");
  revalidatePath("/caja/stock-rapido");
  revalidatePath("/caja/cierre-turno");
  revalidatePath("/meseros");
  revalidatePath("/meseros/mesas");
  revalidatePath("/meseros/mi-rendicion");
  revalidatePath("/admin");
  revalidatePath("/admin/caja");
  revalidatePath("/admin/ventas");
  revalidatePath("/admin/reportes");
}

export async function cobrarCuentaEnCaja(input: {
  pedidoId: string;
  metodo: MetodoPagoCaja;
  partesMixtas?: PartePagoMixtoInput[];
  propina?: number;
  password?: string;
  cobradorId?: string | null;
  usernameCobrador?: string | null;
  asumeResponsabilidadRelevo?: boolean;
  motivoRelevo?: string | null;
}) {
  const supabase = await createClient();
  const {
    data: { user: sesionUser },
  } = await supabase.auth.getUser();

  const dbLectura = (() => {
    try {
      return getAdminSupabase();
    } catch {
      return supabase;
    }
  })();

  const { data: pedido, error: pedErr } = await dbLectura
    .from("pedidos")
    .select("id, mesa_id, mesero_id, total, estado, notas")
    .eq("id", input.pedidoId)
    .maybeSingle();

  if (pedErr) {
    return { error: `Error consultando pedido: ${pedErr.message}` };
  }

  if (!pedido) {
    return { error: `Pedido no encontrado (${input.pedidoId}).` };
  }

  if (pedido.estado === "pagado") {
    return { error: "Este pedido ya fue cobrado." };
  }

  const auth = await resolverCobradorAutorizado({
    cobradorId: input.cobradorId,
    usernameCobrador: input.usernameCobrador,
  });
  if ("error" in auth) return { error: auth.error };

  const cobradorEfectivoId = auth.cobradorId || sesionUser?.id || "";
  const esRelevo = Boolean(
    pedido.mesero_id &&
      cobradorEfectivoId &&
      String(pedido.mesero_id) !== String(cobradorEfectivoId),
  );

  const montoPedido = Number(pedido.total || 0);
  if (montoPedido <= 0) {
    return { error: "El pedido no tiene monto por cobrar." };
  }

  if (esRelevo && !input.asumeResponsabilidadRelevo) {
    return {
      error:
        "Esta mesa fue atendida por otro usuario. Confirma que asumes el cobro de esta mesa.",
    };
  }

  // Evita insertar cobros duplicados si ya existen registros para este pedido
  const { data: cobrosExistentes, error: errExist } = await auth.db
    .from("cobros")
    .select("id")
    .eq("pedido_id", pedido.id)
    .limit(1);

  if (errExist) {
    return { error: `Error verificando cobros previos: ${errExist.message}` };
  }
  if (cobrosExistentes && cobrosExistentes.length > 0) {
    return { error: "Este pedido ya tiene un cobro registrado." };
  }

  const partesValidas = (input.partesMixtas ?? [])
    .map((p) => ({
      metodo: p.metodo,
      monto: Number(Number(p.monto || 0).toFixed(2)),
    }))
    .filter((p) => Number.isFinite(p.monto) && p.monto > 0);

  if (input.metodo === "mixto") {
    const sumaPartes = Number(
      partesValidas.reduce((acc, p) => acc + p.monto, 0).toFixed(2),
    );
    if (partesValidas.length === 0) {
      return {
        error: "Ingresa los montos del pago mixto antes de confirmar.",
      };
    }
    if (Math.abs(sumaPartes - montoPedido) > 0.009) {
      return {
        error: `El pago mixto (Bs ${sumaPartes.toFixed(2)}) debe coincidir con el total del pedido (Bs ${montoPedido.toFixed(2)}).`,
      };
    }
  }

  let nombreMeseroOriginal = "Responsable original";
  if (pedido.mesero_id) {
    const { data: profOrig } = await auth.db
      .from("profiles")
      .select("nombre")
      .eq("id", pedido.mesero_id)
      .maybeSingle();
    if (profOrig?.nombre) nombreMeseroOriginal = profOrig.nombre;
  }

  const propinaRaw = Number(input.propina);
  const propinaLimpia =
    Number.isFinite(propinaRaw) && propinaRaw > 0
      ? Number(propinaRaw.toFixed(2))
      : 0;
  const ahoraIso = new Date().toISOString();

  if (input.metodo === "mixto") {
    const filasMixtas = partesValidas.map((parte, idx) => ({
      pedido_id: pedido.id,
      mesero_id: pedido.mesero_id ?? null,
      registrado_por: auth.cobradorId,
      metodo: parte.metodo,
      monto: parte.monto,
      propina: idx === 0 ? propinaLimpia : 0,
      validado_en_caja: true,
      validado_por: auth.cobradorId,
      validado_en: ahoraIso,
    }));

    const { error: cobroMixErr } = await auth.db
      .from("cobros")
      .insert(filasMixtas);

    if (cobroMixErr) {
      return { error: cobroMixErr.message };
    }
  } else {
    const { error: cobroErr } = await auth.db.from("cobros").insert({
      pedido_id: pedido.id,
      mesero_id: pedido.mesero_id ?? null,
      registrado_por: auth.cobradorId,
      metodo: input.metodo,
      monto: montoPedido,
      propina: propinaLimpia,
      validado_en_caja: true,
      validado_por: auth.cobradorId,
      validado_en: ahoraIso,
    });

    if (cobroErr) {
      return { error: cobroErr.message };
    }
  }

  const notasActuales = pedido.notas ? String(pedido.notas).trim() : "";
  const resumenMixto =
    input.metodo === "mixto"
      ? `Mixto: ${partesValidas
          .map((p) => `${p.metodo.toUpperCase()} Bs ${p.monto.toFixed(2)}`)
          .join(" + ")}`
      : null;
  const marcaRelevo = esRelevo
    ? `[RELEVO DE COBRO] Atendió: ${nombreMeseroOriginal} · Cobró y asumió: ${auth.cobradorNombre}${
        input.motivoRelevo?.trim()
          ? ` · Motivo: ${input.motivoRelevo.trim()}`
          : ""
      }`
    : null;
  const notasCombinadas = [notasActuales, resumenMixto, marcaRelevo]
    .filter(Boolean)
    .join(" · ");

  const { error: updPedErr } = await auth.db
    .from("pedidos")
    .update({
      estado: "pagado",
      updated_at: ahoraIso,
      ...(notasCombinadas ? { notas: notasCombinadas } : {}),
    })
    .eq("id", pedido.id);

  if (updPedErr) {
    return { error: updPedErr.message };
  }

  if (pedido.mesa_id) {
    const { error: updUnidasErr } = await auth.db
      .from("mesas")
      .update({
        unida_con_id: null,
        estado: "sucia",
        updated_at: ahoraIso,
      })
      .eq("unida_con_id", pedido.mesa_id);

    if (updUnidasErr) {
      return { error: updUnidasErr.message };
    }

    const { error: updMesaErr } = await auth.db
      .from("mesas")
      .update({
        estado: "sucia",
        updated_at: ahoraIso,
      })
      .eq("id", pedido.mesa_id);

    if (updMesaErr) {
      return { error: updMesaErr.message };
    }
  }

  revalidarCajaYOperacion();
  return {
    success: true,
    cobradorId: auth.cobradorId,
    cobradorNombre: auth.cobradorNombre,
    meseroOriginalNombre: nombreMeseroOriginal,
    esRelevo,
  };
}

export async function validarCobroEnCaja(cobroId: string) {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { error: "Sesión no válida." };
  }

  const ahoraIso = new Date().toISOString();
  const { error: updErr } = await supabase
    .from("cobros")
    .update({
      validado_en_caja: true,
      validado_por: user.id,
      validado_en: ahoraIso,
    })
    .eq("id", cobroId);

  if (updErr) return { error: updErr.message };

  revalidarCajaYOperacion();
  return { success: true };
}

export async function registrarEgresoCaja(input: {
  motivo: string;
  monto: number;
  lineaNegocio?: "parrilla" | "hamburguesas" | null;
}) {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { error: "Sesión no válida." };
  }

  const motivoLimpio = input.motivo.trim();
  const montoLimpio = Number(input.monto);

  if (!motivoLimpio) {
    return { error: "Escribe el motivo del egreso." };
  }
  if (!Number.isFinite(montoLimpio) || montoLimpio <= 0) {
    return { error: "El monto debe ser mayor a 0." };
  }

  const { error: insErr } = await supabase.from("egresos_caja").insert({
    registrado_por: user.id,
    motivo: motivoLimpio,
    linea_negocio: input.lineaNegocio ?? null,
    monto: montoLimpio,
  });

  if (insErr) return { error: insErr.message };

  revalidarCajaYOperacion();
  return { success: true };
}