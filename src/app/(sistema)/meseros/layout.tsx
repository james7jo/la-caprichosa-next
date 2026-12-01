"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useEffect,
  useState,
  type ReactNode,
  type SVGProps,
} from "react";
import { createClient } from "@/lib/supabase/client";

/* ------------------------------------------------------------------ */
/* Iconos (SVG en línea, mismo trazo en todo el sistema)               */
/* ------------------------------------------------------------------ */

type IconName =
  | "inicio"
  | "mesas"
  | "llevar"
  | "caja"
  | "rendicion"
  | "salir"
  | "admin";

const iconPaths: Record<IconName, ReactNode> = {
  inicio: (
    <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
  ),
  mesas: (
    <>
      <rect x="3" y="5" width="18" height="5" rx="1.5" />
      <path d="M6 10v9M18 10v9" />
    </>
  ),
  llevar: (
    <>
      <path d="M5.5 8h13l.9 12H4.6z" />
      <path d="M9 8a3 3 0 0 1 6 0" />
    </>
  ),
  caja: (
    <>
      <rect x="4" y="10" width="16" height="10" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  rendicion: (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4h6v3H9zM9 12h6M9 16h4" />
    </>
  ),
  salir: (
    <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h11" />
  ),
  admin: <path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 11H5z" />,
};

function Icon({
  name,
  className = "h-5 w-5",
  ...props
}: { name: IconName } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      {iconPaths[name]}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Navegación unificada (Mesero + Cajero en el mismo panel)           */
/* ------------------------------------------------------------------ */

const navMesero: { label: string; href: string; icon: IconName }[] = [
  { label: "Inicio", href: "/meseros", icon: "inicio" },
  { label: "Mesas", href: "/meseros/mesas", icon: "mesas" },
  { label: "Llevar", href: "/meseros/mesas?tipo=llevar", icon: "llevar" },
  { label: "Caja", href: "/caja", icon: "caja" },
  { label: "Rendición", href: "/meseros/mi-rendicion", icon: "rendicion" },
];

/* ------------------------------------------------------------------ */
/* Confirmación de cierre de sesión manual                             */
/* ------------------------------------------------------------------ */

function ConfirmarSalida({
  abierto,
  cargando,
  onCancelar,
  onConfirmar,
}: {
  abierto: boolean;
  cargando: boolean;
  onCancelar: () => void;
  onConfirmar: () => void;
}) {
  useEffect(() => {
    if (!abierto) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !cargando) onCancelar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [abierto, cargando, onCancelar]);

  if (!abierto) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-salir"
    >
      <button
        type="button"
        aria-label="Cerrar"
        onClick={() => !cargando && onCancelar()}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
      />
      <div className="relative w-full max-w-sm rounded-t-3xl border border-white/10 bg-stone-900 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl">
        <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-rose-500/10 text-rose-300">
          <Icon name="salir" className="h-6 w-6" />
        </div>
        <h2
          id="titulo-salir"
          className="text-center text-lg font-bold text-white"
        >
          ¿Cerrar sesión?
        </h2>
        <p className="mt-1.5 text-center text-sm text-stone-400">
          Dejarás de ver tus mesas y pedidos en este dispositivo.
        </p>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <button
            type="button"
            autoFocus
            onClick={onCancelar}
            disabled={cargando}
            className="h-11 rounded-xl border border-white/10 bg-white/5 text-sm font-semibold text-stone-200 transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirmar}
            disabled={cargando}
            className="h-11 rounded-xl bg-rose-500 text-sm font-bold text-white transition hover:bg-rose-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-300 disabled:opacity-60"
          >
            {cargando ? "Saliendo…" : "Cerrar sesión"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

function MeserosContenido({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const tipoActual = searchParams?.get("tipo");

  const [esAdmin, setEsAdmin] = useState(false);
  const [rolUsuario, setRolUsuario] = useState<string | null>(null);
  const [cajaAbierta, setCajaAbierta] = useState<boolean | null>(null);
  const [saliendo, setSaliendo] = useState(false);
  const [confirmando, setConfirmando] = useState(false);

  useEffect(() => {
    let activo = true;
    async function verificarRolYEstadoCaja() {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      if (!userId) return;

      const [{ data: profile }, { data: turnoAbierto }] = await Promise.all([
        supabase.from("profiles").select("rol").eq("id", userId).maybeSingle(),
        supabase
          .from("cierres_caja")
          .select("id")
          .is("cerrado_en", null)
          .neq("estado", "cerrado")
          .order("abierto_en", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (!activo) return;
      const rol = profile?.rol ?? null;
      setRolUsuario(rol);
      setEsAdmin(rol === "admin");
      setCajaAbierta(Boolean(turnoAbierto));
    }

    void verificarRolYEstadoCaja();
    return () => {
      activo = false;
    };
  }, []);

  useEffect(() => {
    if (!rolUsuario || rolUsuario === "admin") return;

    const supabase = createClient();
    const canal = supabase
      .channel("cierre-general-sesiones")
      .on("broadcast", { event: "forzar_salida_operativos" }, () => {
        void supabase.auth.signOut().finally(() => {
          window.location.replace("/login");
        });
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(canal);
    };
  }, [rolUsuario]);

  const isActive = (href: string) => {
    const [base, query] = href.split("?");
    if (base === "/meseros") return pathname === "/meseros";
    if (!pathname.startsWith(base)) return false;
    if (base === "/meseros/mesas") {
      const esLlevar = tipoActual === "llevar";
      return query ? esLlevar : !esLlevar;
    }
    return true;
  };

  async function handleCerrarSesion() {
    if (saliendo) return;
    setSaliendo(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut().catch(() => null);
      await fetch("/api/auth/signout", { method: "POST" }).catch(() => null);
      window.location.replace("/login");
      router.refresh();
    } finally {
      setSaliendo(false);
      setConfirmando(false);
    }
  }

  const bloqueadoPorCajaCerrada =
    rolUsuario !== null && rolUsuario !== "admin" && cajaAbierta === false;

  const focusRing =
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400";

  return (
    <div className="min-h-dvh bg-stone-950 text-stone-100">
      {/* ============ Sidebar (escritorio) ============ */}
      <aside className="hidden border-r border-white/[0.06] bg-stone-900/60 lg:fixed lg:inset-y-0 lg:flex lg:w-64 lg:flex-col">
        <div className="flex items-center gap-3 px-5 py-5">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-400 text-stone-950">
            <Icon name="mesas" className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-white">
              La Caprichosa
            </p>
            <p className="text-xs text-stone-400">Mesero y cajero unificado</p>
          </div>
        </div>

        <nav aria-label="Navegación operativa" className="flex-1 px-3 py-2">
          <ul className="space-y-1">
            {navMesero.map((item) => {
              const active = isActive(item.href);
              return (
                <li key={item.label}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${focusRing} ${
                      active
                        ? "bg-amber-400/10 text-amber-300"
                        : "text-stone-400 hover:bg-white/5 hover:text-stone-100"
                    }`}
                  >
                    {active && (
                      <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-amber-400" />
                    )}
                    <Icon name={item.icon} />
                    <span>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="space-y-1 border-t border-white/[0.06] p-3">
          {esAdmin && (
            <Link
              href="/admin"
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-amber-300 transition-colors hover:bg-amber-400/10 ${focusRing}`}
            >
              <Icon name="admin" />
              <span>Volver al panel admin</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setConfirmando(true)}
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-stone-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300 ${focusRing}`}
          >
            <Icon name="salir" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col lg:pl-64">
        {/* ============ Cabecera (celular) ============ */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-white/[0.06] bg-stone-950/90 px-4 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] backdrop-blur-xl lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-amber-400 text-stone-950">
              <Icon name="mesas" className="h-4 w-4" />
            </div>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-bold text-white">
                La Caprichosa
              </p>
              {cajaAbierta !== null && (
                <p className="flex items-center gap-1.5 text-[11px] text-stone-400">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      cajaAbierta ? "bg-emerald-400" : "bg-stone-500"
                    }`}
                  />
                  {cajaAbierta ? "Caja abierta" : "Caja cerrada"}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {esAdmin && (
              <Link
                href="/admin"
                aria-label="Volver al panel admin"
                className={`grid h-10 w-10 place-items-center rounded-xl text-amber-300 transition-colors hover:bg-amber-400/10 ${focusRing}`}
              >
                <Icon name="admin" />
              </Link>
            )}
            <button
              type="button"
              aria-label="Cerrar sesión"
              onClick={() => setConfirmando(true)}
              className={`grid h-10 w-10 place-items-center rounded-xl text-stone-400 transition-colors hover:bg-white/5 hover:text-rose-300 ${focusRing}`}
            >
              <Icon name="salir" />
            </button>
          </div>
        </header>

        {esAdmin && (
          <div className="border-b border-amber-400/20 bg-amber-400/[0.06] px-4 py-1.5 text-center text-xs text-amber-200 lg:text-left">
            Vista previa como mesero-cajero
          </div>
        )}

        {/* ============ Contenido ============ */}
        <main className="flex-1 p-4 pb-28 sm:p-6 sm:pb-28 lg:pb-6">
          {bloqueadoPorCajaCerrada ? (
            <div className="mx-auto mt-10 max-w-md rounded-3xl border border-white/10 bg-stone-900 p-8 text-center">
              <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-amber-400/10 text-amber-300">
                <Icon name="caja" className="h-7 w-7" />
              </div>
              <h1 className="text-xl font-bold text-white">
                La caja aún no está abierta
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-stone-400">
                El administrador debe abrir la caja con su monto inicial antes
                de que puedas tomar pedidos o cobrar.
              </p>
              <button
                type="button"
                onClick={() => setConfirmando(true)}
                className={`mt-6 h-10 rounded-xl border border-white/10 bg-white/5 px-5 text-sm font-semibold text-stone-200 transition hover:bg-white/10 ${focusRing}`}
              >
                Cerrar sesión
              </button>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* ============ Barra inferior (celular) ============ */}
      <nav
        aria-label="Navegación operativa"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.08] bg-stone-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
      >
        <ul className="mx-auto grid max-w-xl grid-cols-5">
          {navMesero.map((item) => {
            const active = isActive(item.href);
            return (
              <li key={item.label}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${focusRing} ${
                    active
                      ? "text-amber-300"
                      : "text-stone-500 active:text-stone-300"
                  }`}
                >
                  {active && (
                    <span className="absolute inset-x-4 top-0 h-0.5 rounded-b-full bg-amber-400" />
                  )}
                  <Icon name={item.icon} className="h-[22px] w-[22px]" />
                  <span>{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <ConfirmarSalida
        abierto={confirmando}
        cargando={saliendo}
        onCancelar={() => setConfirmando(false)}
        onConfirmar={handleCerrarSesion}
      />
    </div>
  );
}

export default function MeserosLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="grid min-h-dvh place-items-center bg-stone-950 text-sm text-stone-400">
          Cargando panel operativo…
        </div>
      }
    >
      <MeserosContenido>{children}</MeserosContenido>
    </Suspense>
  );
}
