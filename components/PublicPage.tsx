import Link from "next/link";
import { CompanyCredit } from "@/components/CompanyCredit";
import { brand } from "@/lib/brand";

/** A page anyone can read without signing in. */
export function PublicPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="bg-primary px-6 py-6 text-white">
        <div className="mx-auto max-w-3xl">
          <Link href="/login" className="text-xl font-bold tracking-[-0.02em]">{brand.name}</Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-10 text-[17px] leading-relaxed md:py-14">
        <h1 className="mb-6 text-[38px] font-bold leading-[1.05] tracking-[-0.04em] md:text-[52px]">{title}</h1>
        {children}
      </main>
      <footer className="mx-auto w-full max-w-3xl px-6 pb-10 text-muted"><CompanyCredit /></footer>
    </div>
  );
}

export function Clause({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-9 space-y-3 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
      <h2 className="text-2xl font-bold tracking-[-0.02em]">{title}</h2>
      {children}
    </section>
  );
}

export function DraftLabel() {
  return (
    <p role="note" className="rounded-2xl bg-accent-soft px-4 py-3 font-semibold">
      Draft, pending legal review. A lawyer has not checked this page yet.
    </p>
  );
}
