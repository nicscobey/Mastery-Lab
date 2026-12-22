/**
 * Horizontal progress bar with an optional target marker.
 * `value` and `target` are percentages (0–100).
 */
export function ProgressBar({
  value,
  target,
  label,
}: {
  value: number;
  target?: number;
  label: string;
}) {
  const clamped = Math.min(100, Math.max(0, value));
  const meetsTarget = target === undefined || clamped >= target;

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      className="relative h-2.5 w-full rounded-full border border-box bg-white"
    >
      <div
        className={`h-full rounded-full ${
          meetsTarget ? "bg-[#00682f]" : "bg-[#2f7fbf]"
        }`}
        style={{ width: `${clamped}%` }}
      />
      {target !== undefined && (
        <div
          aria-hidden="true"
          className="absolute -top-1 h-4 w-0.5 rounded-full bg-slate-700"
          style={{ left: `calc(${target}% - 1px)` }}
        />
      )}
    </div>
  );
}
