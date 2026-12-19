const SKELETON_ROWS = [1, 2, 3, 4, 5, 6, 7, 8];

export default function Loading() {
  return (
    <div aria-busy="true" aria-live="polite" className="flex flex-col">
      <span className="sr-only">Loading issues</span>
      {SKELETON_ROWS.map((n) => (
        <div key={n} className="h-[92px] border-b border-line bg-surface/60" />
      ))}
    </div>
  );
}
