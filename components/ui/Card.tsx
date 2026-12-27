export function Card({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`bg-surface rounded-3xl ${className}`}
    >
      {children}
    </div>
  );
}
