"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { cerrarSesionesOperativosAlCerrarCaja } from "@/actions/auth.actions";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import {
  bs,
  clasificarItem,
  fechaBo,
  finDia,
  inicioDia,
} from "@/lib/reportes/utilidades";
import {
  ModalCierreJornada,
  type CajaPersonaItem,
  type ResumenGeneralCierre,
} from "@/components/admin/ModalCierreJornada";

type DiaSemana = {
  dia: string;
  nivel: number;
  totalBs: number;
};

type CategoriaKpi = {
  nombre: string;
  emoji: string;
  porcentaje: number;
  montoBs: number;
  hex: string;
};

type EstadoActualKpi = {
  titulo: string;
  emoji: string;
  valor: number;
  estado: string;
  hex: string;
};

type InsumoKpi = {
  id: string;
  nombre: string;
  emoji: string;
  nivel: number;
  estado: string;
  hex: string;
  bajo: boolean;
};

type PersonalOperativo = {
  id: string;
  nombre: string;
  rol: string;
};

const COOLDOWN_MS = 3 * 60 * 1000;

const estilos = `
@keyframes aparece { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes llena { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes sube { from { transform: scaleY(0); } to { transform: scaleY(1); } }
.aparece { opacity: 0; animation: aparece .5s ease-out forwards; }
.llena { transform-origin: left; animation: llena .8s ease-out both; }
.sube { transform-origin: bottom; animation: sube .8s ease-out both; }
@media (prefers-reduced-motion: reduce) {
  .aparece, .llena, .sube { animation: none !important; opacity: 1 !important; }
}
`;

const tarjeta =
  "rounded-3xl border border-white/[0.07] bg-gradient-to-b from-stone-900 to-stone-900/60 p-5 sm:p-6 shadow-lg shadow-black/20";

function claseMetodoPago(
  metodo: string | null | undefined,
): "efectivo" | "qr" | "otros" {
  const m = String(metodo || "").toLowerCase();
  if (m.includes("qr") || m.includes("transf")) return "qr";
  if (m === "" || m.includes("efectivo")) return "efectivo";
  return "otros";
}

function diaSemanaDesdeFechaBo(fechaClave: string): string {
  const diasNombres = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
  const idx = new Date(`${fechaClave}T12:00:00Z`).getUTCDay();
  return diasNombres[idx] || fechaClave.slice(5);
}

function generarUuid(): string {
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

function Anillo({
  valor,
  hex,
  emoji,
}: {
  valor: number;
  hex: string;
  emoji: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(valor)));
  return (
    <div
      className="relative grid h-16 w-16 shrink-0 place-items-center rounded-full"
      style={{ background: `conic-gradient(${hex} ${clamped}%, #292524 0)` }}
    >
      <div className="grid h-[52px] w-[52px] place-items-center rounded-full bg-stone-900 text-xl">
        {emoji}
      </div>
    </div>
  );
}

export default function AdminPage() {
  const [cargando, setCargando] = useState(true);
  const [personal, setPersonal] = useState<PersonalOperativo[]>([]);
  const [cajasTurno, setCajasTurno] = useState<CajaPersonaItem[]>([]);
  const [montosPorPersona, setMontosPorPersona] = useState<
    Record<string, string>
  >({});
  const [mostrandoAperturaModal, setMostrandoAperturaModal] = useState(false);

  const [mostrandoCierreModal, setMostrandoCierreModal] = useState(false);
  const [cargandoResumenCierre, setCargandoResumenCierre] = useState(false);
  const [resumenCierre, setResumenCierre] =
    useState<ResumenGeneralCierre | null>(null);
  const [mesasPendientesCount, setMesasPendientesCount] = useState(0);

  const [procesandoCaja, setProcesandoCaja] = useState(false);
  const [bloqueadoHastaMs, setBloqueadoHastaMs] = useState<number>(0);
  const [ahoraMs, setAhoraMs] = useState<number>(0);

  const [avisoCaja, setAvisoCaja] = useState<{
    tipo: "ok" | "error";
    texto: string;
  } | null>(null);

  const [ahoraKpis, setAhoraKpis] = useState<EstadoActualKpi[]>([
    {
      titulo: "Mesas",
      emoji: "🪑",
      valor: 0,
      estado: "Cargando",
      hex: "#fbbf24",
    },
    {
      titulo: "Cocina",
      emoji: "👨‍🍳",
      valor: 0,
      estado: "Cargando",
      hex: "#34d399",
    },
    {
      titulo: "Entregas",
      emoji: "✅",
      valor: 0,
      estado: "Cargando",
      hex: "#34d399",
    },
  ]);

  const [semana, setSemana] = useState<DiaSemana[]>([
    { dia: "Lun", nivel: 0, totalBs: 0 },
    { dia: "Mar", nivel: 0, totalBs: 0 },
    { dia: "Mié", nivel: 0, totalBs: 0 },
    { dia: "Jue", nivel: 0, totalBs: 0 },
    { dia: "Vie", nivel: 0, totalBs: 0 },
    { dia: "Sáb", nivel: 0, totalBs: 0 },
    { dia: "Dom", nivel: 0, totalBs: 0 },
  ]);

  const [categorias, setCategorias] = useState<CategoriaKpi[]>([
    {
      nombre: "Churrasquería",
      emoji: "🔥",
      porcentaje: 0,
      montoBs: 0,
      hex: "#fbbf24",
    },
    {
      nombre: "Hamburguesería",
      emoji: "🍔",
      porcentaje: 0,
      montoBs: 0,
      hex: "#f97316",
    },
    {
      nombre: "Bebidas / Sodas (50/50)",
      emoji: "🥤",
      porcentaje: 0,
      montoBs: 0,
      hex: "#34d399",
    },
  ]);

  const [insumos, setInsumos] = useState<InsumoKpi[]>([]);

  useEffect(() => {
    const id = setInterval(() => {
      setAhoraMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const segundosRestantesBloqueo = useMemo(() => {
    if (!bloqueadoHastaMs || !ahoraMs) return 0;
    return Math.max(0, Math.ceil((bloqueadoHastaMs - ahoraMs) / 1000));
  }, [bloqueadoHastaMs, ahoraMs]);

  const cajasAbiertas = useMemo(
    () => cajasTurno.filter((c) => !c.cerradoEn && c.estado !== "cerrado"),
    [cajasTurno],
  );

  const hayJornadaAbierta = cajasAbiertas.length > 0;

  const montoInicialTotalTurno = useMemo(
    () => cajasTurno.reduce((acc, c) => acc + c.montoInicial, 0),
    [cajasTurno],
  );

  const calcularResumenTurno = useCallback(
    async (
      cajasReferencia: CajaPersonaItem[],
      montoInicialBase: number,
    ): Promise<ResumenGeneralCierre> => {
      const supabase = createClient();
      const ahoraDate = new Date();
      const desdeTurno =
        cajasReferencia
          .map((c) => c.abiertoEn)
          .filter(Boolean)
          .sort()[0] || inicioDia(fechaBo(ahoraDate));
      const hastaTurno = finDia(fechaBo(ahoraDate));

      const [{ data: cobrosTurno }, { data: egresosTurno }] = await Promise.all(
        [
          supabase
            .from("cobros")
            .select("id, pedido_id, metodo, monto, created_at")
            .gte("created_at", desdeTurno)
            .lte("created_at", hastaTurno),
          supabase
            .from("egresos_caja")
            .select("monto, created_at")
            .gte("created_at", desdeTurno)
            .lte("created_at", hastaTurno),
        ],
      );

      let efectivoCobrado = 0;
      let qrCobrado = 0;
      let otrosCobrado = 0;

      const cobrosPorPedido = new Map<string, number>();
      (cobrosTurno ?? []).forEach((c) => {
        const monto = Number(c.monto || 0);
        const clase = claseMetodoPago(c.metodo);
        if (clase === "efectivo") efectivoCobrado += monto;
        else if (clase === "qr") qrCobrado += monto;
        else otrosCobrado += monto;

        if (c.pedido_id) {
          const k = String(c.pedido_id);
          cobrosPorPedido.set(k, (cobrosPorPedido.get(k) ?? 0) + monto);
        }
      });

      const egresos = (egresosTurno ?? []).reduce(
        (acc, eg) => acc + Number(eg.monto || 0),
        0,
      );

      const efectivoEnCaja = Number(
        (montoInicialBase + efectivoCobrado - egresos).toFixed(2),
      );

      let churrasqueriaBs = 0;
      let hamburgueseriaBs = 0;
      let bebidasCompartidasBs = 0;

      const pedidoIds = Array.from(cobrosPorPedido.keys());
      if (pedidoIds.length > 0) {
        const { data: detalles } = await supabase
          .from("detalle_pedidos")
          .select("pedido_id, nombre_item, linea_negocio, subtotal")
          .in("pedido_id", pedidoIds);

        const subtotalPorPedido = new Map<string, number>();
        (detalles ?? []).forEach((d) => {
          const k = String(d.pedido_id);
          subtotalPorPedido.set(
            k,
            (subtotalPorPedido.get(k) ?? 0) + Number(d.subtotal || 0),
          );
        });

        (detalles ?? []).forEach((d) => {
          const pedId = String(d.pedido_id);
          const cobradoPed = cobrosPorPedido.get(pedId) ?? 0;
          const totalDetPed = subtotalPorPedido.get(pedId) ?? 0;
          const factor =
            totalDetPed > 0 ? Math.min(1, cobradoPed / totalDetPed) : 0;
          const importe = Number(d.subtotal || 0) * factor;

          const clase = clasificarItem(
            d.linea_negocio ? String(d.linea_negocio) : null,
            String(d.nombre_item || ""),
          );
          if (clase === "compartido") {
            bebidasCompartidasBs += importe;
            churrasqueriaBs += importe * 0.5;
            hamburgueseriaBs += importe * 0.5;
          } else if (clase === "churrasqueria") {
            churrasqueriaBs += importe;
          } else {
            hamburgueseriaBs += importe;
          }
        });
      }

      return {
        montoInicial: Number(montoInicialBase.toFixed(2)),
        efectivoCobrado: Number(efectivoCobrado.toFixed(2)),
        qrCobrado: Number(qrCobrado.toFixed(2)),
        otrosCobrado: Number(otrosCobrado.toFixed(2)),
        egresos: Number(egresos.toFixed(2)),
        efectivoEnCaja,
        totalQr: Number(qrCobrado.toFixed(2)),
        churrasqueriaBs: Number(churrasqueriaBs.toFixed(2)),
        hamburgueseriaBs: Number(hamburgueseriaBs.toFixed(2)),
        bebidasCompartidasBs: Number(bebidasCompartidasBs.toFixed(2)),
      };
    },
    [],
  );

  const cargarDashboardReal = useCallback(async () => {
    const supabase = createClient();
    const ahoraDate = new Date();
    setAhoraMs(ahoraDate.getTime());
    const hoyStr = fechaBo(ahoraDate);

    // 1. Personal operativo activo (meseros / cajeros distinto de admin)
    let mapaPerfiles = new Map<string, PersonalOperativo>();
    try {
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, nombre, username, rol, activo")
        .eq("activo", true)
        .order("nombre", { ascending: true });

      const listaOp: PersonalOperativo[] = (profs ?? [])
        .filter((p) => String(p.rol || "").toLowerCase() !== "admin")
        .map((p) => ({
          id: String(p.id),
          nombre: String(p.nombre || p.username || "Personal"),
          rol: String(p.rol || "mesero"),
        }));

      setPersonal(listaOp);
      mapaPerfiles = new Map(listaOp.map((u) => [u.id, u]));
    } catch {
      setPersonal([]);
    }

    // 2. Estado de cajas individuales / turno del día en cierres_caja
    try {
      const { data: cajasData } = await supabase
        .from("cierres_caja")
        .select(
          "id, usuario_id, jornada_id, monto_inicial, abierto_en, cerrado_en, estado, efectivo_contado, diferencia, observaciones",
        )
        .gte("abierto_en", inicioDia(hoyStr))
        .order("abierto_en", { ascending: true });

      const rows = cajasData ?? [];
      const abiertasHoy = rows.filter(
        (r) => !r.cerrado_en && String(r.estado) !== "cerrado",
      );
      const jornadaActivaId =
        abiertasHoy[0]?.jornada_id || rows.at(-1)?.jornada_id || null;

      const filtradas = jornadaActivaId
        ? rows.filter((r) => r.jornada_id === jornadaActivaId)
        : abiertasHoy.length > 0
          ? abiertasHoy
          : rows;

      const mapeadas: CajaPersonaItem[] = filtradas.map((r) => {
        const uid = String(r.usuario_id || "");
        const prof = mapaPerfiles.get(uid);
        return {
          id: String(r.id),
          usuarioId: uid,
          nombre: prof?.nombre || "Cajero / Mesero",
          rol: prof?.rol || "mesero",
          jornadaId: r.jornada_id ? String(r.jornada_id) : null,
          montoInicial: Number(r.monto_inicial || 0),
          abiertoEn: String(r.abierto_en || ""),
          estado: String(r.estado || "abierto"),
          cerradoEn: r.cerrado_en ? String(r.cerrado_en) : null,
          efectivoContado:
            r.efectivo_contado === null || r.efectivo_contado === undefined
              ? null
              : Number(r.efectivo_contado),
          diferencia:
            r.diferencia === null || r.diferencia === undefined
              ? null
              : Number(r.diferencia),
          observaciones: r.observaciones ? String(r.observaciones) : null,
        };
      });

      setCajasTurno(mapeadas);
    } catch {
      setCajasTurno([]);
    }

    // 3. Mesas y pedidos actuales del día operativo en Bolivia
    const [{ data: mesasData }, { data: pedidosHoyData }] = await Promise.all([
      supabase.from("mesas").select("id, estado, habilitada"),
      supabase
        .from("pedidos")
        .select("id, estado, created_at")
        .gte("created_at", inicioDia(hoyStr))
        .lte("created_at", finDia(hoyStr)),
    ]);

    const habilitadas = (mesasData ?? []).filter((m) => m.habilitada !== false);
    const pendientesMesa = habilitadas.filter(
      (m) => m.estado === "ocupada" || m.estado === "sucia",
    ).length;
    setMesasPendientesCount(pendientesMesa);

    const totalMesas = habilitadas.length || 1;
    const ocupadas = habilitadas.filter((m) => m.estado === "ocupada").length;
    const pctMesas = Math.round((ocupadas / totalMesas) * 100);

    const pedidosHoy = pedidosHoyData ?? [];
    const totalPedidosHoy = pedidosHoy.length || 1;
    const enCocina = pedidosHoy.filter(
      (p) =>
        p.estado === "abierto" ||
        p.estado === "en_cocina" ||
        p.estado === "por_cobrar",
    ).length;
    const entregados = pedidosHoy.filter(
      (p) =>
        p.estado === "pagado" ||
        p.estado === "entregado" ||
        p.estado === "cerrado",
    ).length;

    const pctCocina = Math.min(
      100,
      Math.round((enCocina / totalPedidosHoy) * 100),
    );
    const pctEntregas = Math.min(
      100,
      Math.round((entregados / totalPedidosHoy) * 100),
    );

    setAhoraKpis([
      {
        titulo: "Mesas",
        emoji: "🪑",
        valor: pctMesas,
        estado: ocupadas > 0 ? `${ocupadas} ocupadas` : "Sin mesas ocupadas",
        hex: pctMesas >= 70 ? "#fbbf24" : "#34d399",
      },
      {
        titulo: "Cocina",
        emoji: "👨‍🍳",
        valor: pctCocina,
        estado: enCocina > 0 ? `${enCocina} en curso` : "Fluida",
        hex: enCocina > 4 ? "#f97316" : "#34d399",
      },
      {
        titulo: "Entregas",
        emoji: "✅",
        valor: pctEntregas,
        estado: `${entregados} completados hoy`,
        hex: "#34d399",
      },
    ]);

    // 4. Cobros de los últimos 7 días en hora de Bolivia
    const hace7Dias = new Date(ahoraDate.getTime() - 6 * 86400000);
    const desdeSemana = inicioDia(fechaBo(hace7Dias));

    const { data: cobrosSemana } = await supabase
      .from("cobros")
      .select("id, pedido_id, monto, created_at")
      .gte("created_at", desdeSemana)
      .lte("created_at", finDia(hoyStr));

    const totalesPorDia: Record<string, number> = {};
    (cobrosSemana ?? []).forEach((c) => {
      const fBo = fechaBo(new Date(String(c.created_at)));
      totalesPorDia[fBo] = (totalesPorDia[fBo] || 0) + Number(c.monto || 0);
    });

    const diasConstruidos: DiaSemana[] = [];
    for (let i = 6; i >= 0; i--) {
      const dt = new Date(ahoraDate.getTime() - i * 86400000);
      const fechaClave = fechaBo(dt);
      diasConstruidos.push({
        dia: diaSemanaDesdeFechaBo(fechaClave),
        nivel: 0,
        totalBs: totalesPorDia[fechaClave] || 0,
      });
    }

    const maxDia = Math.max(...diasConstruidos.map((d) => d.totalBs), 0);
    setSemana(
      diasConstruidos.map((d) => ({
        ...d,
        nivel:
          maxDia > 0 ? Math.max(6, Math.round((d.totalBs / maxDia) * 100)) : 0,
      })),
    );

    // 5. Categorías reales desde detalle_pedidos de hoy
    const idsPedidosHoy = pedidosHoy.map((p) => String(p.id));
    let montoChurrasco = 0;
    let montoHamburguesa = 0;
    let montoCompartido = 0;

    if (idsPedidosHoy.length > 0) {
      const { data: detHoy } = await supabase
        .from("detalle_pedidos")
        .select("pedido_id, nombre_item, linea_negocio, subtotal")
        .in("pedido_id", idsPedidosHoy);

      (detHoy ?? []).forEach((d) => {
        const clase = clasificarItem(
          d.linea_negocio ? String(d.linea_negocio) : null,
          String(d.nombre_item || ""),
        );
        const sub = Number(d.subtotal || 0);
        if (clase === "churrasqueria") montoChurrasco += sub;
        else if (clase === "hamburgueseria") montoHamburguesa += sub;
        else montoCompartido += sub;
      });
    }

    const sumaCat = montoChurrasco + montoHamburguesa + montoCompartido;
    const pctCh =
      sumaCat > 0 ? Math.round((montoChurrasco / sumaCat) * 100) : 0;
    const pctHa =
      sumaCat > 0 ? Math.round((montoHamburguesa / sumaCat) * 100) : 0;
    const pctCo = sumaCat > 0 ? Math.max(0, 100 - pctCh - pctHa) : 0;

    setCategorias([
      {
        nombre: "Churrasquería",
        emoji: "🔥",
        porcentaje: pctCh,
        montoBs: montoChurrasco,
        hex: "#fbbf24",
      },
      {
        nombre: "Hamburguesería",
        emoji: "🍔",
        porcentaje: pctHa,
        montoBs: montoHamburguesa,
        hex: "#f97316",
      },
      {
        nombre: "Bebidas / Sodas (50/50)",
        emoji: "🥤",
        porcentaje: pctCo,
        montoBs: montoCompartido,
        hex: "#34d399",
      },
    ]);

    // 6. Stock / Inventario desde menu_items
    try {
      const { data: invData } = await supabase
        .from("menu_items")
        .select("id, nombre, stock_actual, stock_minimo, controlar_stock")
        .eq("activo", true)
        .eq("controlar_stock", true)
        .limit(6);

      if (invData && invData.length > 0) {
        setInsumos(
          invData.map((item) => {
            const actual = Number(item.stock_actual || 0);
            const minimo = Math.max(1, Number(item.stock_minimo || 5));
            const pct = Math.max(
              0,
              Math.min(100, Math.round((actual / (minimo * 3)) * 100)),
            );
            const esBajo = actual <= minimo;
            return {
              id: String(item.id),
              nombre: String(item.nombre || "Ítem"),
              emoji: esBajo ? "🧊" : "🥩",
              nivel: pct,
              estado: esBajo ? "Bajo" : pct < 55 ? "Justo" : "Bien",
              hex: esBajo ? "#f43f5e" : pct < 55 ? "#fbbf24" : "#34d399",
              bajo: esBajo,
            };
          }),
        );
      } else {
        setInsumos([]);
      }
    } catch {
      setInsumos([]);
    }

    setCargando(false);
  }, []);

  useEffect(() => {
    void cargarDashboardReal();
  }, [cargarDashboardReal]);

  function abrirModalAperturaPorPersona() {
    if (procesandoCaja || segundosRestantesBloqueo > 0) return;
    if (personal.length === 0) {
      setAvisoCaja({
        tipo: "error",
        texto:
          "No hay personal operativo activo (meseros/cajeros) registrado para asignar monto inicial.",
      });
      return;
    }
    const inicialMap: Record<string, string> = {};
    personal.forEach((p) => {
      inicialMap[p.id] = montosPorPersona[p.id] ?? "";
    });
    setMontosPorPersona(inicialMap);
    setMostrandoAperturaModal(true);
  }

  const todosMontosInicialesValidos = useMemo(() => {
    if (personal.length === 0) return false;
    return personal.every((p) => {
      const val = (montosPorPersona[p.id] ?? "").trim();
      if (val === "") return false;
      const num = Number(val);
      return !Number.isNaN(num) && num >= 0;
    });
  }, [personal, montosPorPersona]);

  async function handleConfirmarAperturaPorPersona() {
    if (segundosRestantesBloqueo > 0 || !todosMontosInicialesValidos) return;

    setProcesandoCaja(true);
    setAvisoCaja(null);

    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user?.id) {
        throw new Error("No se encontró el usuario administrador autenticado.");
      }

      const jornadaId = generarUuid();
      const ahoraIso = new Date().toISOString();

      const filasInsertar = personal.map((persona) => {
        const montoNum = Number((montosPorPersona[persona.id] ?? "0").trim());
        return {
          usuario_id: persona.id,
          jornada_id: jornadaId,
          tipo_cierre: "individual",
          monto_inicial: montoNum,
          abierto_en: ahoraIso,
          abierto_por: user.id,
          estado: "abierto",
        };
      });

      const { error } = await supabase
        .from("cierres_caja")
        .insert(filasInsertar);

      if (error) throw error;

      const totalAsignado = filasInsertar.reduce(
        (acc, f) => acc + Number(f.monto_inicial || 0),
        0,
      );

      setMontosPorPersona({});
      setMostrandoAperturaModal(false);
      setBloqueadoHastaMs(Date.now() + COOLDOWN_MS);
      setAvisoCaja({
        tipo: "ok",
        texto: `Jornada abierta para ${filasInsertar.length} persona(s) · Suma de montos iniciales: ${bs(totalAsignado)}.`,
      });
      await cargarDashboardReal();
    } catch (e) {
      setAvisoCaja({
        tipo: "error",
        texto:
          e instanceof Error
            ? e.message
            : "No se pudo abrir la caja por persona.",
      });
    } finally {
      setProcesandoCaja(false);
    }
  }

  async function abrirModalCierreConDetalle() {
    if (!hayJornadaAbierta || procesandoCaja || segundosRestantesBloqueo > 0)
      return;
    setMostrandoCierreModal(true);
    setCargandoResumenCierre(true);
    try {
      const res = await calcularResumenTurno(
        cajasTurno,
        montoInicialTotalTurno,
      );
      setResumenCierre(res);
    } finally {
      setCargandoResumenCierre(false);
    }
  }

  const bajos = insumos.filter((i) => i.bajo);
  let acumulado = 0;
  const tramos = categorias.map((c) => {
    const inicio = acumulado;
    acumulado += c.porcentaje;
    return { ...c, inicio };
  });

  const formatoCooldown = `${Math.floor(segundosRestantesBloqueo / 60)}:${String(
    segundosRestantesBloqueo % 60,
  ).padStart(2, "0")}`;

  return (
    <main className="relative min-h-screen bg-stone-950 text-stone-100">
      <style dangerouslySetInnerHTML={{ __html: estilos }} />

      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-80"
        style={{
          background:
            "radial-gradient(60% 100% at 50% 0%, rgba(249,115,22,0.18), transparent)",
        }}
      />

      <div className="relative mx-auto max-w-5xl space-y-6 p-4 sm:p-6 md:p-8">
        <header className="aparece flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap gap-3">
            <Link
              href="/admin/ventas"
              className="flex-1 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 px-5 py-3.5 text-center text-base font-bold text-stone-950 shadow-lg shadow-orange-600/25 transition hover:brightness-110 active:scale-95 md:flex-none"
            >
              🍽️ Tomar pedido
            </Link>
            <Link
              href="/admin/caja"
              className="flex-1 rounded-2xl border border-white/15 bg-white/5 px-5 py-3.5 text-center text-base font-bold text-white transition hover:bg-white/10 active:scale-95 md:flex-none"
            >
              💰 Caja
            </Link>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-stone-900/90 p-2.5">
            {!hayJornadaAbierta ? (
              <button
                type="button"
                disabled={procesandoCaja || segundosRestantesBloqueo > 0}
                onClick={abrirModalAperturaPorPersona}
                className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-black text-stone-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {procesandoCaja
                  ? "Abriendo..."
                  : segundosRestantesBloqueo > 0
                    ? `Bloqueado (${formatoCooldown})`
                    : "🔓 Abrir caja por persona"}
              </button>
            ) : (
              <>
                <div className="px-2 text-xs">
                  <span className="font-extrabold text-emerald-300">
                    🟢 Jornada abierta ({cajasAbiertas.length} persona(s))
                  </span>
                  <span className="ml-2 text-stone-400">
                    Inicial total: {bs(montoInicialTotalTurno)}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={procesandoCaja || segundosRestantesBloqueo > 0}
                  onClick={() => void abrirModalCierreConDetalle()}
                  className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-black text-white transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {procesandoCaja
                    ? "Cerrando..."
                    : segundosRestantesBloqueo > 0
                      ? `Resguardo (${formatoCooldown})`
                      : "🔒 Cerrar caja"}
                </button>
              </>
            )}
          </div>
        </header>

        {avisoCaja && (
          <div
            className={`rounded-2xl border px-4 py-3 text-sm font-bold ${
              avisoCaja.tipo === "ok"
                ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
                : "border-rose-400/35 bg-rose-500/15 text-rose-200"
            }`}
          >
            {avisoCaja.texto}
          </div>
        )}

        {/* Modal de apertura individual por persona */}
        {mostrandoAperturaModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-lg space-y-4 rounded-3xl border border-white/10 bg-stone-900 p-6 shadow-2xl">
              <div>
                <h3 className="text-lg font-black text-white">
                  Abrir caja por persona
                </h3>
                <p className="mt-0.5 text-xs text-stone-400">
                  Asigna el monto inicial de cada mesero/cajero (puede ser 0, 2
                  o más). Se guardará en su cierre individual.
                </p>
              </div>

              <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                {personal.map((persona) => (
                  <div
                    key={persona.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-stone-950 p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-white">
                        {persona.nombre}
                      </p>
                      <p className="text-[11px] uppercase text-stone-400">
                        {persona.rol}
                      </p>
                    </div>
                    <label className="flex items-center gap-1.5 text-xs text-stone-300">
                      <span>Bs</span>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={montosPorPersona[persona.id] ?? ""}
                        onChange={(e) =>
                          setMontosPorPersona((prev) => ({
                            ...prev,
                            [persona.id]: e.target.value,
                          }))
                        }
                        placeholder="Ej. 0 o 2"
                        className="w-24 rounded-xl border border-white/15 bg-stone-900 px-2.5 py-1.5 text-right text-sm font-bold text-white placeholder:font-normal placeholder:text-stone-500"
                      />
                    </label>
                  </div>
                ))}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setMostrandoAperturaModal(false)}
                  className="flex-1 rounded-xl border border-white/15 bg-stone-950 py-2.5 text-xs font-bold text-stone-300"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={procesandoCaja || !todosMontosInicialesValidos}
                  onClick={() => void handleConfirmarAperturaPorPersona()}
                  className="flex-1 rounded-xl bg-emerald-400 py-2.5 text-xs font-black text-stone-950 hover:bg-emerald-300 disabled:opacity-45"
                >
                  {procesandoCaja ? "Abriendo..." : "Confirmar apertura"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal externo de cierre por persona + cierre general */}
        <ModalCierreJornada
          abierto={mostrandoCierreModal && hayJornadaAbierta}
          cajasTurno={cajasTurno}
          resumenGeneral={resumenCierre}
          cargandoResumen={cargandoResumenCierre}
          mesasPendientesCount={mesasPendientesCount}
          procesandoGeneral={procesandoCaja}
          onCerrarModal={() => {
            setMostrandoCierreModal(false);
            setResumenCierre(null);
          }}
          onRefrescarTurno={cargarDashboardReal}
          onConfirmarCierreGeneral={async ({
            recibidoPorCajaId,
            obsPorCajaId,
            esperadoPorCajaId,
          }) => {
            setProcesandoCaja(true);
            setAvisoCaja(null);
            try {
              const supabase = createClient();
              const {
                data: { user },
              } = await supabase.auth.getUser();

              const datos =
                resumenCierre ??
                (await calcularResumenTurno(
                  cajasTurno,
                  montoInicialTotalTurno,
                ));
              const totalVentasTurno = Number(
                (
                  datos.efectivoCobrado +
                  datos.qrCobrado +
                  datos.otrosCobrado
                ).toFixed(2),
              );
              const cerradoIso = new Date().toISOString();

              let totalRecibidoPersonas = 0;
              let totalDiferenciaPersonas = 0;

              for (const cajaPersona of cajasTurno) {
                const contadoNum = Number(
                  recibidoPorCajaId[cajaPersona.id] ?? 0,
                );
                const esperadoPersona = Number(
                  (
                    esperadoPorCajaId[cajaPersona.id] ??
                    cajaPersona.montoInicial
                  ).toFixed(2),
                );
                const difPersona = Number(
                  (contadoNum - esperadoPersona).toFixed(2),
                );
                const obsTexto = (obsPorCajaId[cajaPersona.id] ?? "").trim();

                totalRecibidoPersonas += contadoNum;
                totalDiferenciaPersonas += difPersona;

                const { error: errPersona } = await supabase
                  .from("cierres_caja")
                  .update({
                    estado: "cerrado",
                    cerrado_en: cerradoIso,
                    cerrado_por: user?.id ?? null,
                    efectivo_esperado: esperadoPersona,
                    efectivo_contado: contadoNum,
                    diferencia: difPersona,
                    observaciones: obsTexto || null,
                  })
                  .eq("id", cajaPersona.id);

                if (errPersona) throw errPersona;
              }

              await supabase
                .from("operaciones_mesero")
                .update({
                  estado: "cerrada",
                  cerrada_en: cerradoIso,
                  cerro_sesion_en: cerradoIso,
                })
                .eq("estado", "abierta");

              const resSesiones = await cerrarSesionesOperativosAlCerrarCaja();
              if (resSesiones?.error) {
                throw new Error(resSesiones.error);
              }

              // Dispara salida directa hacia /login en sesiones operativas activas
              const canalCierre = supabase.channel("cierre-general-sesiones");
              await canalCierre.send({
                type: "broadcast",
                event: "forzar_salida_operativos",
                payload: { cerradoEn: cerradoIso },
              });
              await supabase.removeChannel(canalCierre);

              setMostrandoCierreModal(false);
              setResumenCierre(null);
              setBloqueadoHastaMs(Date.now() + COOLDOWN_MS);
              setAvisoCaja({
                tipo: "ok",
                texto: `Caja general cerrada · Sesiones operativas cerradas · Recibido personas: ${bs(totalRecibidoPersonas)} · Diferencia acumulada: ${bs(totalDiferenciaPersonas)} · Total ventas: ${bs(totalVentasTurno)}.`,
              });
              await cargarDashboardReal();
            } catch (err) {
              setAvisoCaja({
                tipo: "error",
                texto:
                  err instanceof Error
                    ? err.message
                    : "No se pudo cerrar la caja general.",
              });
            } finally {
              setProcesandoCaja(false);
            }
          }}
        />

        {/* Título */}
        <div className="aparece" style={{ animationDelay: "60ms" }}>
          <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            Resumen del día
          </h1>
          <p className="mt-1 text-base text-stone-400">
            {cargando
              ? "Sincronizando con la base de datos..."
              : "Movimiento, ventas e inventario en tiempo real."}
          </p>
        </div>

        {/* Aviso */}
        {bajos.length > 0 && (
          <Link
            href="/admin/inventario-compras"
            className="aparece group flex items-center justify-between gap-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 transition hover:bg-rose-500/15"
            style={{ animationDelay: "120ms" }}
          >
            <span className="flex items-center gap-3 text-base text-rose-100">
              <span className="text-xl">⚠️</span>
              <span>
                <b>{bajos.map((b) => b.nombre).join(", ")}</b> está bajo.
                Conviene reponer pronto.
              </span>
            </span>
            <span className="shrink-0 text-sm font-bold text-rose-300 transition group-hover:translate-x-1">
              Ver →
            </span>
          </Link>
        )}

        {/* Estado actual */}
        <section
          className="aparece grid grid-cols-1 gap-4 sm:grid-cols-3"
          style={{ animationDelay: "180ms" }}
        >
          {ahoraKpis.map((a) => (
            <div
              key={a.titulo}
              className={`${tarjeta} flex items-center gap-4`}
            >
              <Anillo valor={a.valor} hex={a.hex} emoji={a.emoji} />
              <div>
                <p className="text-sm font-medium text-stone-400">{a.titulo}</p>
                <p className="text-lg font-extrabold leading-tight text-white">
                  {a.estado}
                </p>
                <p className="text-sm font-bold" style={{ color: a.hex }}>
                  {a.valor}%
                </p>
              </div>
            </div>
          ))}
        </section>

        {/* Semana */}
        <section
          className={`${tarjeta} aparece space-y-6`}
          style={{ animationDelay: "240ms" }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold text-white">
                Ingresos de los últimos 7 días
              </h2>
              <p className="text-sm text-stone-400">
                Cobros reales registrados en base de datos.
              </p>
            </div>
            <Link
              href="/admin/reportes"
              className="shrink-0 rounded-full border border-white/10 px-4 py-1.5 text-sm font-semibold text-amber-300 transition hover:bg-white/5"
            >
              Reportes →
            </Link>
          </div>

          <div className="relative">
            <div
              aria-hidden
              className="absolute inset-x-0 top-0 flex h-40 flex-col justify-between"
            >
              {[0, 1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="border-t border-dashed border-white/[0.06]"
                />
              ))}
            </div>

            <div className="relative grid grid-cols-7 items-end gap-2 sm:gap-4">
              {semana.map((d, i) => {
                const fuerte = d.nivel >= 85 && d.totalBs > 0;
                return (
                  <div
                    key={`${d.dia}-${i}`}
                    className="flex flex-col items-center gap-2"
                  >
                    <div className="flex h-40 w-full max-w-[52px] items-end">
                      <div
                        style={{
                          height: `${d.nivel}%`,
                          animationDelay: `${300 + i * 70}ms`,
                        }}
                        title={`${d.dia}: ${bs(d.totalBs)}`}
                        className={`sube relative w-full rounded-t-xl rounded-b-md ${
                          fuerte
                            ? "bg-gradient-to-t from-orange-600 to-amber-300 shadow-[0_0_24px_rgba(251,146,60,0.35)]"
                            : "bg-gradient-to-t from-stone-700 to-stone-500"
                        }`}
                      >
                        {fuerte && (
                          <span className="absolute -top-7 left-1/2 -translate-x-1/2 text-lg">
                            🔥
                          </span>
                        )}
                      </div>
                    </div>
                    <span
                      className={`text-sm font-bold ${
                        fuerte ? "text-amber-300" : "text-stone-400"
                      }`}
                    >
                      {d.dia}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Categorías + Inventario */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section
            className={`${tarjeta} aparece space-y-5`}
            style={{ animationDelay: "320ms" }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-extrabold text-white">
                  Aporte por línea hoy
                </h2>
                <p className="text-sm text-stone-400">
                  Calculado desde detalle de pedidos
                </p>
              </div>
              <Link
                href="/admin/ventas"
                className="shrink-0 rounded-full border border-white/10 px-4 py-1.5 text-sm font-semibold text-amber-300 transition hover:bg-white/5"
              >
                Ventas →
              </Link>
            </div>

            <div className="flex h-3.5 w-full gap-1 overflow-hidden rounded-full">
              {tramos.map((c) => (
                <div
                  key={c.nombre}
                  title={`${c.nombre}: ${c.porcentaje}% (${bs(c.montoBs)})`}
                  style={{ width: `${c.porcentaje}%`, background: c.hex }}
                  className="h-full rounded-full"
                />
              ))}
            </div>

            <ul className="space-y-3">
              {categorias.map((c) => (
                <li
                  key={c.nombre}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="flex items-center gap-3 text-base text-stone-100">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ background: c.hex }}
                    />
                    <span>{c.emoji}</span>
                    {c.nombre}
                  </span>
                  <span className="text-base font-extrabold text-white">
                    {c.porcentaje}%{" "}
                    <span className="text-xs font-normal text-stone-400">
                      ({bs(c.montoBs)})
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section
            className={`${tarjeta} aparece space-y-5`}
            style={{ animationDelay: "400ms" }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-extrabold text-white">
                  Inventario
                </h2>
                <p className="text-sm text-stone-400">
                  Insumos en base de datos
                </p>
              </div>
              <Link
                href="/admin/inventario-compras"
                className="shrink-0 rounded-full border border-white/10 px-4 py-1.5 text-sm font-semibold text-amber-300 transition hover:bg-white/5"
              >
                Ver todo →
              </Link>
            </div>

            {insumos.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-white/10 py-8 text-center text-sm text-stone-400">
                Sin insumos registrados o por configurar en inventario.
              </p>
            ) : (
              <ul className="space-y-5">
                {insumos.map((item, i) => (
                  <li key={item.id} className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2.5 text-base text-stone-100">
                        <span className="text-xl">{item.emoji}</span>
                        {item.nombre}
                      </span>
                      <span
                        className="rounded-full px-3 py-0.5 text-sm font-bold"
                        style={{
                          color: item.hex,
                          background: `${item.hex}1f`,
                        }}
                      >
                        {item.estado}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-stone-800">
                      <div
                        style={{
                          width: `${item.nivel}%`,
                          background: item.hex,
                          animationDelay: `${500 + i * 100}ms`,
                        }}
                        className="llena h-full rounded-full"
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <footer className="pb-2 pt-2 text-center text-xs text-stone-600">
          La Caprichosa Grill &amp; Burger
        </footer>
      </div>
    </main>
  );
}
