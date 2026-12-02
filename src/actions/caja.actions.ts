"use server";

import { revalidatePath } from "next/cache";
import { createClient as createSupabaseJsClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

export type MetodoPagoCaja = "efectivo" | "qr" | "transferencia" | "tarjeta";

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

async function verificarCredencialCobrador(input: {
  password?: string;
  cobradorId?: string | null;
  usernameCobrador?: string | null;
  requiereClave?: boolean;
}) {
  const password = String(input.password || "");
  const supabase = await createClient();
  const {
    data: { user: sesionUser },
  } = await supabase.auth.getUser();

  if (!sesionUser && !password.trim()) {
    return {
      error: "Sesión no válida o contraseña faltante." as const,
    };
  }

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

  if (!perfilObjetivo) {
    return {
      error: `No se encontró el perfil (${idObjetivo || "sin ID"}) en profiles.` as const,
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

  const esMismaSesion = Boolean(
    sesionUser && String(sesionUser.id) === String(perfilObjetivo.id),
  );
  const debeValidarPassword =
    Boolean(input.requiereClave) || !esMismaSesion || Boolean(password.trim());

  if (debeValidarPassword) {
    if (!password.trim()) {
      return {
        error:
          "Ingresa tu contraseña para confirmar quién realiza el cobro." as const,
      };
    }

    let emailAuth: string | null = null;
    if (dbAdmin) {
      const { data: authUserData } = await dbAdmin.auth.admin.getUserById(
        perfilObjetivo.id,
      );
      emailAuth = authUserData?.user?.email ?? null;
    }

    const usernameLimpio = limpiarUsername(perfilObjetivo.username || "");
    const emailObjetivo =
      emailAuth ||
      (usernameLimpio ? `${usernameLimpio}@${DOMINIO_INTERNO}` : null) ||
      (esMismaSesion ? (sesionUser?.email ?? null) : null);

    if (!emailObjetivo) {
      return {
        error: "No se pudo identificar el correo de acceso del cobrador." as const,
      };
    }

    const verificador = createSupabaseJsClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );

    const { data: authData, error: authErr } =
      await verificador.auth.signInWithPassword({
        email: emailObjetivo,
        password,
      });

    if (authErr || !authData.user) {
      return {
        error: "Contraseña incorrecta. Verifica tu credencial." as const,
      };
    }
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

  const cobradorSolicitado = String(
    input.cobradorId || sesionUser?.id || "",
  ).trim();
  const esRelevo = Boolean(
    pedido.mesero_id &&
      cobradorSolicitado &&
      String(pedido.mesero_id) !== cobradorSolicitado,
  );
  const esMismaSesionYDueno = Boolean(
    sesionUser &&
      cobradorSolicitado === String(sesionUser.id) &&
      (!pedido.mesero_id || String(pedido.mesero_id) === String(sesionUser.id)),
  );

  const auth = await verificarCredencialCobrador({
    password: input.password,
    cobradorId: input.cobradorId,
    usernameCobrador: input.usernameCobrador,
    requiereClave: !esMismaSesionYDueno || esRelevo,
  });
  if ("error" in auth) return { error: auth.error };

  const monto = Number(pedido.total || 0);
  if (monto <= 0) {
    return { error: "El pedido no tiene monto por cobrar." };
  }

  if (esRelevo && !input.asumeResponsabilidadRelevo) {
    return {
      error:
        "Esta mesa pertenece a otro usuario. Confirma explícitamente que asumes la responsabilidad del cobro por relevo.",
    };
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

  const propinaLimpia = Math.max(0, Number(input.propina) || 0);
  const ahoraIso = new Date().toISOString();

  const { error: cobroErr } = await auth.db.from("cobros").insert({
    pedido_id: pedido.id,
    mesero_id: pedido.mesero_id ?? null,
    registrado_por: auth.cobradorId,
    metodo: input.metodo,
    monto,
    propina: propinaLimpia,
    validado_en_caja: true,
    validado_por: auth.cobradorId,
    validado_en: ahoraIso,
  });

  if (cobroErr) {
    return { error: cobroErr.message };
  }

  const notasActuales = pedido.notas ? String(pedido.notas).trim() : "";
  const marcaRelevo = esRelevo
    ? `[RELEVO DE COBRO] Atendió: ${nombreMeseroOriginal} · Cobró y asumió: ${auth.cobradorNombre}${
        input.motivoRelevo?.trim()
          ? ` · Motivo: ${input.motivoRelevo.trim()}`
          : ""
      }`
    : null;
  const notasCombinadas = [notasActuales, marcaRelevo]
    .filter(Boolean)
    .join(" | ");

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