export default function CajaLoading() {
  return (
    <div className="min-h-dvh bg-stone-950 p-4 sm:p-6 text-stone-100">
      <div className="mx-auto max-w-6xl space-y-5 animate-pulse">
        <div className="flex items-center justify-between">
          <div className="h-7 w-48 rounded-xl bg-stone-800" />
          <div className="h-9 w-28 rounded-xl bg-stone-800" />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="h-24 rounded-2xl bg-stone-900 border border-stone-800" />
          <div className="h-24 rounded-2xl bg-stone-900 border border-stone-800" />
          <div className="h-24 rounded-2xl bg-stone-900 border border-stone-800" />
          <div className="h-24 rounded-2xl bg-stone-900 border border-stone-800" />
        </div>
        <div className="h-80 rounded-2xl bg-stone-900 border border-stone-800" />
      </div>
    </div>
  );
}
