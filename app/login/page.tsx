import Link from "next/link";
import { signIn, signUp } from "./actions";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Field";
import { isSupabaseConfigured } from "@/lib/env";
import type { Metadata } from "next";
import { brand } from "@/lib/brand";
import { MIN_PASSWORD } from "@/lib/password";
import { CompanyCredit } from "@/components/CompanyCredit";
import { ForgetDevice } from "@/components/ForgetDevice";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}): Promise<Metadata> {
  const { mode } = await searchParams;
  return { title: mode === "signup" ? "Create account" : "Sign in" };
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  const mode = params.mode === "signup" ? "signup" : "signin";
  const redirectTo = params.redirectTo ?? "/dashboard";
  const demoMode = !isSupabaseConfigured();

  return (
    <main className="flex min-h-screen flex-1 flex-col lg:flex-row">
      <ForgetDevice />
      <section className="flex flex-col justify-between gap-10 bg-primary px-6 py-8 text-white lg:w-[56%] lg:px-16 lg:py-12">
        <p className="text-xl font-bold tracking-[-0.02em]">{brand.name}</p>
        <div>
          <h1 className="max-w-2xl text-[44px] font-bold leading-none tracking-[-0.045em] lg:text-[80px]">
            Less time on email. More time with campers.
          </h1>
          <p className="mt-5 max-w-xl text-lg lg:mt-7 lg:text-xl">
            {`${brand.name} `}writes the reply from your camp&apos;s own answers. You check it. Nothing is ever sent for you.
          </p>
        </div>
        <p className="hidden text-[#c5d9ce] lg:block"><CompanyCredit /></p>
      </section>

      <section className="flex flex-1 flex-col justify-center px-6 py-10 lg:px-16">
        <div className="w-full max-w-md">
          {demoMode && (
            <div className="mb-9 border-b border-[#b4c8bd] pb-9">
              <h2 className="text-[32px] font-bold leading-tight tracking-[-0.03em]">Try it with a made-up camp</h2>
              <p className="mb-5 mt-2">No sign-up. Please don&apos;t enter real family details.</p>
              <form action={signIn}>
                <Button type="submit" variant="main" size="lg" className="w-full sm:w-auto">Open the demo</Button>
              </form>
            </div>
          )}

          <h2 className={demoMode ? "text-xl font-bold" : "text-[32px] font-bold leading-tight tracking-[-0.03em]"}>
            {mode === "signup" ? "Create your account" : demoMode ? `Already using ${brand.name}?` : "Sign in"}
          </h2>

          {params.notice && <p role="status" className="mt-4 rounded-2xl bg-surface px-4 py-3 font-medium">{params.notice}</p>}
          {params.error && <p role="alert" className="mt-4 rounded-2xl bg-danger-soft px-4 py-3 font-medium text-danger">{params.error}</p>}

          {mode === "signin" ? (
            <form action={signIn} className="mt-5 space-y-4">
              <input type="hidden" name="redirectTo" value={redirectTo} />
              <div>
                <Label htmlFor="email">Email</Label>
                <Input id="email" name="email" type="email" autoComplete="email" required className="!h-13" />
              </div>
              <div>
                <Label htmlFor="password">Password</Label>
                <Input id="password" name="password" type="password" autoComplete="current-password" required className="!h-13" />
              </div>
              <Button type="submit" variant={demoMode ? "secondary" : "main"} size="lg">Sign in</Button>
              {!demoMode && (
                <p>
                  <Link href="/login/reset" className="font-semibold underline underline-offset-4">Forgot your password?</Link>
                </p>
              )}
            </form>
          ) : (
            <form action={signUp} className="mt-5 space-y-4">
              <div>
                <Label htmlFor="fullName">Your name</Label>
                <Input id="fullName" name="fullName" autoComplete="name" required className="!h-13" />
              </div>
              <div>
                <Label htmlFor="campName">Camp name</Label>
                <Input id="campName" name="campName" autoComplete="organization" className="!h-13" />
              </div>
              <div>
                <Label htmlFor="signup-email">Email</Label>
                <Input id="signup-email" name="email" type="email" autoComplete="email" required className="!h-13" />
              </div>
              <div>
                <Label htmlFor="signup-password">Password, at least {MIN_PASSWORD} characters</Label>
                <Input id="signup-password" name="password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD} required className="!h-13" />
              </div>
              <Button type="submit" variant={demoMode ? "secondary" : "main"} size="lg">Create account</Button>
            </form>
          )}

          <p className="mt-6">
            {mode === "signin" ? "New here? " : "Already have an account? "}
            <Link href={mode === "signin" ? "/login?mode=signup" : "/login?mode=signin"} className="font-semibold underline underline-offset-4">
              {mode === "signin" ? "Create an account" : "Sign in"}
            </Link>
          </p>
          <p className="mt-6 text-muted">
            <Link href="/privacy" className="underline underline-offset-4">Privacy</Link> and{" "}
            <Link href="/terms" className="underline underline-offset-4">terms</Link>
          </p>
          <p className="mt-10 text-muted lg:hidden"><CompanyCredit /></p>
        </div>
      </section>
    </main>
  );
}
