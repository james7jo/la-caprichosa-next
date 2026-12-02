export default function CajaVentasLoading() {
  return (
    <div className="space-y-4 py-2 text-stone-100 animate-pulse">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="h-8 w-36 rounded-xl bg-stone-800" />
        <div className="flex gap-2">
          <div className="h-9 w-24 rounded-xl bg-stone-800" />
          <div className="h-9 w-24 rounded-xl bg-stone-800" />
        </div>
      </div>
      <div className="h-96 rounded-2xl border border-white/[0.07] bg-stone-900" />
    </div>
  );
}
