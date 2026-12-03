import { createClient } from "@/lib/supabase/client";
import { fechaBo, finDia, inicioDia } from "@/lib/reportes/utilidades";

export type CajaPersonaItem = {
  id: string;
  usuarioId: string;
  nombre: string;
  rol: string;
  jornadaId: string | null;
  montoInicial: number;
  abiertoEn: string;
  estado: string;
  cerradoEn: string | null;
  efectivoContado: number | null;
  diferencia: number | null;
  observaciones: string | null;
};

export type ResumenGeneralCierre = {
  montoInicial: number;
  efectivoCobrado: number;
  qrCobrado: number;
  otrosCobrado: number;
  egresos: number;
  efectivoEnCaja: number;
  totalQr: number;
  churrasqueriaBs: number;
  hamburgueseriaBs: number;
  bebidasCompartidasBs: number;
};

export type DetalleCobroPersona = {
  id: string;
  pedidoId: string | null;
  metodo: string;
  monto: number;
  propina: number;
  hora: string;
  etiqueta: string;
  atendioNombre: string;
  cobroNombre: string;
  esRelevo: boolean;
};

export type DetalleEgresoPersona = {
  id: string;
  motivo: string;
  monto: number;
  hora: string;
};

export type MetricaPersona = {
  efectivoCobrado: number;
  qrCobrado: number;
  totalCobrado: number;
  egresosPersona: number;
  totalConInicial: number;
  cobros: DetalleCobroPersona[];
  egresos: DetalleEgresoPersona[];
};

export type InfoPerfil = {
  username: string | null;
  fotoUrl: string | null;
};

export function claseMetodo(
  m: string | null | undefined,
): "efectivo" | "qr" | "otros" {
  const x = String(m || "").toLowerCase().trim();
  if (x.includes("qr") || x.includes("transf")) return "qr";
  if (x === "" || x.includes("efectivo")) return "efectivo";
  return "otros";
}

export function generarUuid(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function calcularEsperadoPersona(
  montoInicial: number,
  metrica?: MetricaPersona,
): number {
  const ef = Number(metrica?.efectivoCobrado ?? 0);
  const eg = Number(metrica?.egresosPersona ?? 0);
  return Number((Number(montoInicial || 0) + ef - eg).toFixed(2));
}

export async function cargarDatosCierrePorPersona(
  cajasTurno: CajaPersonaItem[],
): Promise<{
  listaAuditables: CajaPersonaItem[];
  metricasPorUsuario: Record<string, MetricaPersona>;
  perfilesInfo: Record<string, InfoPerfil>;
}> {
  const supabase = createClient();
  const hoyBo = fechaBo(new Date());
  const inicioHoyBo = inicioDia(hoyBo);
  const finHoyBo = finDia(hoyBo);

  const [
    { data: cobrosRows, error: errCobros },
    { data: egresosRows, error: errEgresos },
    { data: pedidosRows },
    { data: mesasRows },
    { data: perfilesRows },
    { data: cajasBdRows },
    {
      data: { user: usuarioActual },
    },
  ] = await Promise.all([
    supabase
      .from("cobros")
      .select(
        "id, pedido_id, mesero_id, registrado_por, validado_por, metodo, monto, propina, created_at",
      )
      .gte("created_at", inicioHoyBo)
      .lte("created_at", finHoyBo)
      .order("created_at", { ascending: false }),
    supabase
      .from("egresos_caja")
      .select("id, registrado_por, motivo, monto, created_at")
      .gte("created_at", inicioHoyBo)
      .lte("created_at", finHoyBo)
      .order("created_at", { ascending: false }),
    supabase
      .from("pedidos")
      .select("id, origen, mesa_id, mesero_id, cliente_nombre, estado"),
    supabase.from("mesas").select("id, numero, nombre"),
    supabase.from("profiles").select("*"),
    supabase
      .from("cierres_caja")
      .select(
        "id, usuario_id, jornada_id, monto_inicial, abierto_en, cerrado_en, estado, efectivo_contado, diferencia, observaciones",
      )
      .gte("abierto_en", inicioHoyBo)
      .order("abierto_en", { ascending: true }),
    supabase.auth.getUser(),
  ]);

  if (errCobros) throw errCobros;
  if (errEgresos) throw errEgresos;

  const mapaPerfiles = new Map(
    (perfilesRows ?? []).map((p) => [String(p.id).trim(), p]),
  );

  const perfilesInfo: Record<string, InfoPerfil> = {};
  (perfilesRows ?? []).forEach((p) => {
    const uid = String(p.id).trim();
    const foto = String(
      p.avatar_url ??
        p.foto_url ??
        p.foto ??
        p.imagen_url ??
        p.url_foto ??
        p.avatar ??
        "",
    ).trim();
    perfilesInfo[uid] = {
      username: p.username ? String(p.username) : null,
      fotoUrl: /^(https?:|data:image|\/)/i.test(foto) ? foto : null,
    };
  });

  const mapaPedidos = new Map(
    (pedidosRows ?? []).map((p) => [String(p.id).trim(), p]),
  );
  const mapaMesas = new Map(
    (mesasRows ?? []).map((m) => [
      String(m.id).trim(),
      m.nombre || `Mesa ${m.numero}`,
    ]),
  );

  const cobrosValidos = (cobrosRows ?? []).filter((cb) => {
    if (!cb.pedido_id) return true;
    const ped = mapaPedidos.get(String(cb.pedido_id).trim());
    return String(ped?.estado || "").toLowerCase() !== "anulado";
  });

  // Priorizar filas de cierres_caja abiertas hoy; si todas están cerradas, tomar las de hoy
  const filasHoyBd = (cajasBdRows ?? []).filter((r) => Boolean(r.usuario_id));
  const abiertasHoyBd = filasHoyBd.filter(
    (r) => !r.cerrado_en && String(r.estado || "").toLowerCase() !== "cerrado",
  );
  const fuenteCajas: any[] =
    abiertasHoyBd.length > 0
      ? abiertasHoyBd
      : filasHoyBd.length > 0
        ? filasHoyBd
        : cajasTurno;

  const baseLista: CajaPersonaItem[] = [];
  const indicePorUsuario = new Map<string, number>();

  for (const r of fuenteCajas) {
    const uid = String(r.usuario_id ?? r.usuarioId ?? "").trim();
    if (!uid) continue;

    const prof = mapaPerfiles.get(uid);
    const montoIni = Number(r.monto_inicial ?? r.montoInicial ?? 0);
    const item: CajaPersonaItem = {
      id: String(r.id),
      usuarioId: uid,
      nombre: prof?.nombre || prof?.username || r.nombre || "Usuario",
      rol: String(prof?.rol || r.rol || "mesero"),
      jornadaId: r.jornada_id
        ? String(r.jornada_id)
        : (r.jornadaId ?? null),
      montoInicial: Number.isNaN(montoIni) ? 0 : montoIni,
      abiertoEn: String(r.abierto_en ?? r.abiertoEn ?? inicioHoyBo),
      estado: String(r.estado || "abierto"),
      cerradoEn:
        r.cerrado_en ?? r.cerradoEn ? String(r.cerrado_en ?? r.cerradoEn) : null,
      efectivoContado:
        (r.efectivo_contado ?? r.efectivoContado) === null ||
        (r.efectivo_contado ?? r.efectivoContado) === undefined
          ? null
          : Number(r.efectivo_contado ?? r.efectivoContado),
      diferencia:
        r.diferencia === null || r.diferencia === undefined
          ? null
          : Number(r.diferencia),
      observaciones: r.observaciones ? String(r.observaciones) : null,
    };

    const idxExistente = indicePorUsuario.get(uid);
    if (idxExistente === undefined) {
      indicePorUsuario.set(uid, baseLista.length);
      baseLista.push(item);
    } else {
      // Si ya existía, sumar montoInicial si había más de una apertura
      baseLista[idxExistente] = {
        ...baseLista[idxExistente],
        montoInicial: Number(
          (baseLista[idxExistente].montoInicial + item.montoInicial).toFixed(2),
        ),
      };
    }
  }

  function asegurarUsuarioEnLista(uid: string, rolDefecto = "mesero") {
    const limpio = uid.trim();
    if (!limpio || indicePorUsuario.has(limpio)) return;
    const prof = mapaPerfiles.get(limpio);
    indicePorUsuario.set(limpio, baseLista.length);
    baseLista.push({
      id: `pendiente-bd-${limpio}`,
      usuarioId: limpio,
      nombre: prof?.nombre || prof?.username || "Usuario",
      rol: String(prof?.rol || rolDefecto),
      jornadaId: baseLista[0]?.jornadaId ?? null,
      montoInicial: 0,
      abiertoEn: inicioHoyBo,
      estado: "abierto",
      cerradoEn: null,
      efectivoContado: null,
      diferencia: null,
      observaciones: null,
    });
  }

  // Asegurar que aparezcan todos los que cobraron, registraron egresos o son el admin actual
  cobrosValidos.forEach((cb) => {
    const cobradorId = String(
      cb.registrado_por || cb.validado_por || cb.mesero_id || "",
    ).trim();
    if (cobradorId) asegurarUsuarioEnLista(cobradorId, "mesero");
  });

  (egresosRows ?? []).forEach((eg) => {
    const respId = String(eg.registrado_por || "").trim();
    if (respId) asegurarUsuarioEnLista(respId, "mesero");
  });

  if (usuarioActual?.id) {
    asegurarUsuarioEnLista(String(usuarioActual.id), "admin");
  }

  const metricasPorUsuario: Record<string, MetricaPersona> = {};
  baseLista.forEach((c) => {
    metricasPorUsuario[c.usuarioId] = {
      efectivoCobrado: 0,
      qrCobrado: 0,
      totalCobrado: 0,
      egresosPersona: 0,
      totalConInicial: Number(c.montoInicial.toFixed(2)),
      cobros: [],
      egresos: [],
    };
  });

  cobrosValidos.forEach((cb) => {
    const cobradorId = String(
      cb.registrado_por || cb.validado_por || cb.mesero_id || "",
    ).trim();
    if (!cobradorId || !metricasPorUsuario[cobradorId]) return;

    const ped = cb.pedido_id
      ? mapaPedidos.get(String(cb.pedido_id).trim())
      : null;
    const atendioId = String(ped?.mesero_id || cb.mesero_id || "").trim();

    const profAtendio = atendioId ? mapaPerfiles.get(atendioId) : null;
    const profCobro = mapaPerfiles.get(cobradorId);

    const atendioNombre =
      profAtendio?.nombre || profAtendio?.username || "Sin asignar";
    const cobroNombre = profCobro?.nombre || profCobro?.username || "Usuario";
    const esRelevo = Boolean(
      atendioId && cobradorId && atendioId !== cobradorId,
    );

    const monto = Number(cb.monto || 0);
    const propina = Number(cb.propina || 0);
    const metodoStr = String(cb.metodo || "efectivo").toLowerCase();
    const clase = claseMetodo(metodoStr);

    if (clase === "efectivo") {
      metricasPorUsuario[cobradorId].efectivoCobrado = Number(
        (metricasPorUsuario[cobradorId].efectivoCobrado + monto).toFixed(2),
      );
    } else if (clase === "qr") {
      metricasPorUsuario[cobradorId].qrCobrado = Number(
        (metricasPorUsuario[cobradorId].qrCobrado + monto).toFixed(2),
      );
    }

    metricasPorUsuario[cobradorId].totalCobrado = Number(
      (metricasPorUsuario[cobradorId].totalCobrado + monto).toFixed(2),
    );

    let etiqueta = "Cobro directo";
    const mesaKey = ped?.mesa_id ? String(ped.mesa_id).trim() : "";
    if (mesaKey && mapaMesas.has(mesaKey)) {
      etiqueta = mapaMesas.get(mesaKey)!;
    } else if (ped?.origen === "llevar") {
      etiqueta = "Para llevar";
    } else if (ped?.origen === "mostrador") {
      etiqueta = "Mostrador";
    }
    if (ped?.cliente_nombre) {
      etiqueta += ` · ${ped.cliente_nombre}`;
    }

    metricasPorUsuario[cobradorId].cobros.push({
      id: String(cb.id),
      pedidoId: cb.pedido_id ? String(cb.pedido_id) : null,
      metodo: metodoStr.toUpperCase(),
      monto,
      propina,
      hora: String(cb.created_at),
      etiqueta,
      atendioNombre,
      cobroNombre,
      esRelevo,
    });
  });

  (egresosRows ?? []).forEach((eg) => {
    const respId = String(eg.registrado_por || "").trim();
    if (!respId || !metricasPorUsuario[respId]) return;
    const montoEg = Number(eg.monto || 0);
    metricasPorUsuario[respId].egresosPersona = Number(
      (metricasPorUsuario[respId].egresosPersona + montoEg).toFixed(2),
    );
    metricasPorUsuario[respId].egresos.push({
      id: String(eg.id),
      motivo: String(eg.motivo || "Egreso"),
      monto: montoEg,
      hora: String(eg.created_at),
    });
  });

  baseLista.forEach((c) => {
    const m = metricasPorUsuario[c.usuarioId];
    const ef = Number((m?.efectivoCobrado ?? 0).toFixed(2));
    const qr = Number((m?.qrCobrado ?? 0).toFixed(2));
    const tot = Number((m?.totalCobrado ?? 0).toFixed(2));
    const egP = Number((m?.egresosPersona ?? 0).toFixed(2));
    metricasPorUsuario[c.usuarioId] = {
      ...m,
      efectivoCobrado: ef,
      qrCobrado: qr,
      totalCobrado: tot,
      egresosPersona: egP,
      totalConInicial: Number((c.montoInicial + ef - egP).toFixed(2)),
    };
  });

  return { listaAuditables: baseLista, metricasPorUsuario, perfilesInfo };
}

export async function guardarEntregaIndividualEnBd(params: {
  caja: CajaPersonaItem;
  contadoNum: number;
  esperadoPersona: number;
  obsTexto: string;
}): Promise<string> {
  const { caja, contadoNum, esperadoPersona, obsTexto } = params;
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const difPersona = Number((contadoNum - esperadoPersona).toFixed(2));

  if (caja.id.startsWith("pendiente-bd-")) {
    const { data: insertada, error: insError } = await supabase
      .from("cierres_caja")
      .insert({
        usuario_id: caja.usuarioId,
        jornada_id: caja.jornadaId || generarUuid(),
        tipo_cierre: "individual",
        monto_inicial: Number(caja.montoInicial.toFixed(2)),
        abierto_en: caja.abiertoEn || new Date().toISOString(),
        abierto_por: user?.id ?? null,
        cerrado_por: user?.id ?? null,
        estado: "abierto",
        efectivo_esperado: esperadoPersona,
        efectivo_contado: contadoNum,
        diferencia: difPersona,
        observaciones: obsTexto || null,
      })
      .select("id")
      .single();

    if (insError) throw insError;
    return String(insertada.id);
  }

  const { error } = await supabase
    .from("cierres_caja")
    .update({
      cerrado_por: user?.id ?? null,
      efectivo_esperado: esperadoPersona,
      efectivo_contado: contadoNum,
      diferencia: difPersona,
      observaciones: obsTexto || null,
    })
    .eq("id", caja.id);

  if (error) throw error;
  return caja.id;
}