import type { Metadata } from "next";
import Link from "next/link";
import { requireCamp } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { DEMO_FAQ_URL } from "@/lib/demo/sample-faq";
import { BackLink } from "@/components/ui/Detail";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { ImportForm } from "./ImportForm";

export const metadata: Metadata = { title: "Bring in answers" };

export const dynamic = "force-dynamic";

export default async function KnowledgeImportPage() {
  const { role } = await requireCamp();
  const demo = !isSupabaseConfigured();

  return (
    <div>
      <BackLink href="/knowledge-base" label="Camp answers" />
      <PageHeader
        title="Bring in answers you already have"
        description="Your website or parent handbook may already answer what parents ask. Bring those answers in, check them, and replies will use them."
      />
      {role !== "director" ? (
        <Card className="p-5 md:p-8">
          <p>
            Only the camp director can import from a web page. You can still{" "}
            <Link href="/knowledge-base" className="text-primary underline">
              add answers by hand
            </Link>
            .
          </p>
        </Card>
      ) : (
        <>
          {demo ? (
            <p className="mb-5 rounded-2xl bg-accent-soft px-4 py-3 font-medium">
              In the demo, any address reads a made-up camp page instead of the internet.
            </p>
          ) : null}
          <ImportForm exampleUrl={demo ? DEMO_FAQ_URL : "https://yourcamp.ca/faq"} />
        </>
      )}
    </div>
  );
}
