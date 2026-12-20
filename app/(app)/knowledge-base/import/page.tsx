import type { Metadata } from "next";
import Link from "next/link";
import { Link2 as Link2Icon } from "lucide-react";
import { requireCamp } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { DEMO_FAQ_URL } from "@/lib/demo/sample-faq";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { ImportForm } from "./ImportForm";

export const metadata: Metadata = { title: "Import from your FAQ page" };

export const dynamic = "force-dynamic";

export default async function KnowledgeImportPage() {
  const { role } = await requireCamp();
  const demo = !isSupabaseConfigured();

  return (
    <div>
      <PageHeader
        icon={Link2Icon}
        eyebrow="Camp knowledge"
        title="Import from your FAQ page"
        description="Your website already answers most parent questions. Bring those answers in, check them, and drafts will use them."
      />
      {role !== "director" ? (
        <Card>
          <p className="text-sm text-muted">
            Only the camp director can import from a web page. You can still{" "}
            <Link href="/knowledge-base" className="text-primary underline">
              add entries by hand
            </Link>
            .
          </p>
        </Card>
      ) : (
        <>
          {demo ? (
            <p className="mb-4 rounded-xl bg-surface-muted px-3 py-2 text-sm text-muted">
              Demo mode: any address you paste reads a sample camp FAQ page instead of the internet.
            </p>
          ) : null}
          <ImportForm exampleUrl={demo ? DEMO_FAQ_URL : "https://yourcamp.ca/faq"} />
        </>
      )}
    </div>
  );
}
