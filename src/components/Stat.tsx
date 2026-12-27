export function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="flex flex-col items-center">
      <span className="font-display text-lg font-extrabold tabular-nums text-white">{value}</span>
      <span className="text-[11px] font-semibold uppercase tracking-wider text-ash">{label}</span>
    </div>
  );
}

export function StatRow({ children }: { children: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-2">{children}</div>;
}
