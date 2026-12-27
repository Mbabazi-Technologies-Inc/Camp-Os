/** A whole-page message for when there's nothing else to show, with a way onward. */
export function Problem({ title, children, action }: { title: string; children: React.ReactNode; action: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-xl px-6 py-16 text-center md:py-24">
      <h1 className="text-[32px] font-bold leading-[1.1] tracking-[-0.03em] md:text-[42px]">{title}</h1>
      <p className="mt-3 text-lg text-muted">{children}</p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">{action}</div>
    </div>
  );
}
