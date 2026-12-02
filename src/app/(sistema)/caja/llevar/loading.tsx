export default function CajaLlevarLoading() {
  return (
    <div className="space-y-4 py-2 text-stone-100 animate-pulse">
      <div className="flex items-center justify-between">
        <div className="h-7 w-44 rounded-xl bg-stone-800" />
        <div className="h-9 w-36 rounded-xl bg-stone-800" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-36 rounded-2xl bg-stone-900 border border-stone-800" />
        <div className="h-36 rounded-2xl bg-stone-900 border border-stone-800" />
        <div className="h-36 rounded-2xl bg-stone-900 border border-stone-800" />
      </div>
    </div>
  );
}
