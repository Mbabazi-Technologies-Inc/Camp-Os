"use client";

import { Button, LinkButton } from "@/components/ui/Button";
import { Problem } from "@/components/ui/Problem";

// Next already logs the error on the server. Nothing is logged here, because an
// error can quote what was on the page.
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <Problem
      title="Something went wrong"
      action={
        <>
          <Button type="button" size="lg" onClick={() => retry()}>Try again</Button>
          <LinkButton href="/dashboard" size="lg" variant="secondary">Go to Today</LinkButton>
        </>
      }
    >
      That&apos;s on us, not you. If it keeps happening, wait a few minutes and try again.
    </Problem>
  );
}
