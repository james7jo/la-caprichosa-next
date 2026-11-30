"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fechaBo } from "@/lib/reportes/utilidades";
import { cerrarOperacionMesero } from "@/actions/operaciones.actions";

type PedidoAtendidoDetalle = {
  id: string;
  mesa_id: string | null;
  mesero_id: string | null;
  origen: string;
  estado: string;
  created_at: string;
};

type MesaInfo = {
  id: string;
  numero: number;
  nombre?: string | null;
  zona: string;
  estado: string;
  habilitada: boolean;
  mesero_actual_id?: string | null;
};

type PerfilInfo = {
  id: string;
  nombre: string;
};

type FilaMesaAtendida = {
  clave: string;
  mesaEtiqueta: string;
  zona: string;
  meseroNombre: string;
  horaAtencion: string;
  estadoActual: string;
};

const tarjetaClase =
  "rounded-3xl border border-white/[0.07] bg-gradient-to-b from-stone-900 to-stone-900/60 p-5 sm:p-6 shadow-lg shadow-black/20";

function formatearHoraBo(iso: string) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("es-BO", {
    timeZone: "America/La_Paz",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

export default function CajaCierreTurnoPage() {
  const router = useRouter();
  const [pedidosHoy, setPedidosHoy] = useState<PedidoAtendidoDetalle[]>([]);
  const [mesas, setMesas] = useState<MesaInfo[]>([]);
  const [perfiles, setPerfiles] = useState<PerfilInfo[]>([]);

  const [motivoSalida, setMotivoSalida] = useState("");
  const [salidaAnticipada, setSalidaAnticipada] = useState(true);
  const [cargando, setCargando] = useState(true);

  const [aviso, setAviso] = useState<{
    tipo: "ok" | "error" | "alerta";
    texto: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 4000);
    return () => clearTimeout(t);
  }, [aviso]);

  const cargarDatosTurno = useCallback(async () => {
    const supabase = createClient();
    const hoyBo = fechaBo(new Date());

    const [{ data: pedData }, { data: mesData }, { data: profData }] =
      await Promise.all([
        supabase
          .from("pedidos")
          .select("id, mesa_id, mesero_id, origen, estado, created_at")
          .gte("created_at", `${hoyBo}T00:00:00-04:00`)
          .lte("created_at", `${hoyBo}T23:59:59-04:00`)
          .order("created_at", { ascending: false }),
        supabase
          .from("mesas")
          .select(
            "id, numero, nombre, zona, estado, habilitada, mesero_actual_id",
          )
          .order("numero", { ascending: true }),
        supabase.from("profiles").select("id, nombre"),
      ]);

    setPedidosHoy((pedData as PedidoAtendidoDetalle[] | null) ?? []);
    setMesas((mesData as MesaInfo[] | null) ?? []);
    setPerfiles((profData as PerfilInfo[] | null) ?? []);
    setCargando(false);
  }, []);

  useEffect(() => {
    void cargarDatosTurno();

    const supabase = createClient();
    const canal = supabase
      .channel(`turno-mesas-rt-${Date.now()}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "mesas" },
        () => {
          void cargarDatosTurno();
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "pedidos" },
        () => {
          void cargarDatosTurno();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(canal);
    };
  }, [cargarDatosTurno]);

  const mesasPorId = new Map<string, MesaInfo>();
  mesas.forEach((m) => mesasPorId.set(m.id, m));

  const nombresPorId = new Map<string, string>();
  perfiles.forEach((p) => nombresPorId.set(p.id, p.nombre || "Mesero"));

  const mesasAtendidasDetalle: FilaMesaAtendida[] = (() => {
    const vistas = new Set<string>();
    const filas: FilaMesaAtendida[] = [];

    for (const ped of pedidosHoy) {
      if (!ped.mesa_id) continue;
      const mesa = mesasPorId.get(ped.mesa_id);
      const clave = `${ped.mesa_id}-${ped.mesero_id ?? "sin"}`;
      if (vistas.has(clave)) continue;
      vistas.add(clave);

      const meseroId = ped.mesero_id || mesa?.mesero_actual_id || null;
      filas.push({
        clave,
        mesaEtiqueta: mesa?.nombre || (mesa ? `Mesa ${mesa.numero}` : "Mesa"),
        zona: mesa?.zona || "Salón",
        meseroNombre: meseroId
          ? nombresPorId.get(meseroId) || "Mesero"
          : "Sin asignar",
        horaAtencion: formatearHoraBo(ped.created_at),
        estadoActual: mesa?.estado || "disponible",
      });
    }

    return filas;
  })();

  const totalMesasAtendidas = mesasAtendidasDetalle.length;
  const mesasOcupadas = mesas.filter(
    (m) => m.habilitada && m.estado === "ocupada",
  ).length;
  const mesasSucias = mesas.filter(
    (m) => m.habilitada && m.estado === "sucia",
  ).length;
  const mesasDisponibles = mesas.filter(
    (m) => m.habilitada && m.estado === "disponible",
  ).length;

  function handleRegistrarSalidaTurno(e: React.FormEvent) {
    e.preventDefault();
    setAviso(null);

    const motivoLimpio = motivoSalida.trim();
    if (!motivoLimpio) {
      setAviso({
        tipo: "error",
        texto: "Escribe el motivo de tu salida o permiso.",
      });
      return;
    }

    startTransition(async () => {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      const prefijo = salidaAnticipada
        ? "[SALIDA ANTICIPADA / PERMISO]"
        : "[SALIDA DE TURNO]";
      const res = await cerrarOperacionMesero(`${prefijo} ${motivoLimpio}`);

      if (res?.error) {
        setAviso({ tipo: "error", texto: res.error });
        return;
      }

      if (user?.id) {
        await supabase.from("salidas_turno").insert({
          usuario_id: user.id,
          rol: "cajera",
          motivo: motivoLimpio,
          salida_anticipada: salidaAnticipada,
          hora_bolivia: res.horaBolivia ?? null,
          salio_en: new Date().toISOString(),
        });
      }

      setMotivoSalida("");
      setAviso({
        tipo: salidaAnticipada || res.cierreAnticipado ? "alerta" : "ok",
        texto: `Salida de turno registrada (${res.horaBolivia ?? "BO"}). Quedó guardada para el administrador.`,
      });
      await cargarDatosTurno();
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-extrabold tracking-tight text-white">
          Salida de turno y mesas atendidas
        </h2>
        <p className="mt-1 text-xs text-stone-400 sm:text-sm">
          Registra tu salida o permiso de turno para control del administrador y
          revisa las mesas atendidas en la jornada.
        </p>
      </div>

      {aviso && (
        <div
          className={`rounded-2xl border px-4 py-3 text-sm font-bold ${
            aviso.tipo === "error"
              ? "border-rose-400/35 bg-rose-500/15 text-rose-200"
              : aviso.tipo === "alerta"
                ? "border-amber-400/35 bg-amber-400/15 text-amber-200"
                : "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
          }`}
        >
          {aviso.texto}
        </div>
      )}

      {cargando ? (
        <div className="h-64 animate-pulse rounded-3xl bg-stone-900/70" />
      ) : (
        <>
          {/* Resumen operativo sin montos de dinero */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className={`${tarjetaClase} border-amber-400/30`}>
              <p className="text-xs font-extrabold text-amber-300">
                Mesas atendidas hoy
              </p>
              <p className="mt-1 text-2xl font-black text-white">
                {totalMesasAtendidas}
              </p>
            </div>
            <div className={`${tarjetaClase} border-sky-400/30`}>
              <p className="text-xs font-extrabold text-sky-300">
                Ocupadas ahora
              </p>
              <p className="mt-1 text-2xl font-black text-white">
                {mesasOcupadas}
              </p>
            </div>
            <div className={`${tarjetaClase} border-rose-400/30`}>
              <p className="text-xs font-extrabold text-rose-300">
                Sucias por limpiar
              </p>
              <p className="mt-1 text-2xl font-black text-white">
                {mesasSucias}
              </p>
            </div>
            <div className={`${tarjetaClase} border-emerald-400/30`}>
              <p className="text-xs font-extrabold text-emerald-300">
                Disponibles ahora
              </p>
              <p className="mt-1 text-2xl font-black text-white">
                {mesasDisponibles}
              </p>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Registro de salida de turno / permiso */}
            <section className={`${tarjetaClase} space-y-4 lg:col-span-5`}>
              <h3 className="text-base font-extrabold text-white">
                Registrar salida de turno / permiso
              </h3>
              <p className="text-xs text-stone-400">
                Si sales de tu sesión o pides permiso antes de terminar, se
                guardará la hora exacta y el motivo para que el administrador lo
                revise.
              </p>

              <form onSubmit={handleRegistrarSalidaTurno} className="space-y-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-stone-300">
                    Motivo de salida o permiso
                  </label>
                  <input
                    type="text"
                    required
                    value={motivoSalida}
                    onChange={(e) => setMotivoSalida(e.target.value)}
                    placeholder="Ej. permiso médico / urgencia familiar"
                    className="w-full rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-sm text-white"
                  />
                </div>

                <label className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-stone-950 px-3.5 py-2.5 text-xs font-bold text-stone-200">
                  <input
                    type="checkbox"
                    checked={salidaAnticipada}
                    onChange={(e) => setSalidaAnticipada(e.target.checked)}
                    className="h-4 w-4 rounded accent-amber-400"
                  />
                  Salida anticipada / permiso antes de hora
                </label>

                <button
                  type="submit"
                  disabled={isPending}
                  className="w-full rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 py-3.5 text-sm font-black text-stone-950 shadow-lg shadow-orange-600/25 transition hover:brightness-110 disabled:opacity-50"
                >
                  {isPending
                    ? "Guardando salida..."
                    : "Registrar salida de turno"}
                </button>
              </form>
            </section>

            {/* Detalle de cada mesa atendida y qué mesero la atendió */}
            <section className={`${tarjetaClase} space-y-4 lg:col-span-7`}>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-white">
                    Detalle de mesas atendidas en el turno
                  </h3>
                  <p className="text-xs text-stone-400">
                    Mesa, sección, hora de atención y mesero asignado.
                  </p>
                </div>
                <span className="rounded-full border border-white/10 bg-stone-950 px-3 py-1 text-xs font-extrabold text-amber-300">
                  {totalMesasAtendidas} mesa(s)
                </span>
              </div>

              {mesasAtendidasDetalle.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-xs text-stone-400">
                  Aún no se registran mesas atendidas hoy.
                </div>
              ) : (
                <ul className="divide-y divide-white/[0.06] text-xs">
                  {mesasAtendidasDetalle.map((item) => (
                    <li
                      key={item.clave}
                      className="flex flex-wrap items-center justify-between gap-2 py-3"
                    >
                      <div>
                        <p className="text-sm font-extrabold text-white">
                          {item.mesaEtiqueta}{" "}
                          <span className="text-xs font-semibold text-stone-400">
                            · {item.zona}
                          </span>
                        </p>
                        <p className="mt-0.5 text-stone-300">
                          Mesero:{" "}
                          <span className="font-bold text-amber-300">
                            {item.meseroNombre}
                          </span>{" "}
                          · Hora:{" "}
                          <span className="text-stone-400">
                            {item.horaAtencion}
                          </span>
                        </p>
                      </div>

                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold uppercase ${
                          item.estadoActual === "ocupada"
                            ? "bg-amber-400/20 text-amber-300"
                            : item.estadoActual === "sucia"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-emerald-500/20 text-emerald-300"
                        }`}
                      >
                        {item.estadoActual}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
