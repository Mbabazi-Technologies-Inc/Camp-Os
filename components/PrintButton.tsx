"use client";

import { Button } from "@/components/ui/Button";

export function PrintButton() {
  return (
    <Button type="button" variant="main" size="lg" onClick={() => window.print()}>
      Print or save as PDF
    </Button>
  );
}
