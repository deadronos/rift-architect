export function ViewportLoading() {
  return (
    <div
      role="status"
      className="pointer-events-none absolute inset-0 z-10 grid place-items-center text-center text-xs text-slate-300"
    >
      <span className="rounded-md border border-slate-800 bg-slate-950/85 px-3 py-1.5">
        Loading 3D dungeon…
      </span>
    </div>
  );
}
