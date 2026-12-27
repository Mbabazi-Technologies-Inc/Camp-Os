import type { Metadata } from "next";
import { requireCamp } from "@/lib/auth";
import { createKnowledgeEntry, addStarterPack } from "./actions";
import { PageHeader } from "@/components/ui/PageHeader";
import { LinkButton } from "@/components/ui/Button";
import { AddPanel } from "@/components/ui/AddPanel";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input, Textarea, Select, Label } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { AnswerList } from "@/components/knowledge/AnswerList";
import { KNOWLEDGE_CATEGORY_LABELS } from "@/lib/labels";

export const metadata: Metadata = { title: "Camp answers" };

export const dynamic = "force-dynamic";

export default async function KnowledgeBasePage() {
  const { supabase, role } = await requireCamp();
  const isDirector = role === "director";
  const { data: entries } = await supabase
    .from("knowledge_base")
    .select("*")
    .order("title", { ascending: true });

  return (
    <div>
      <PageHeader
        title="What your camp tells parents"
        description="Replies are only written from what's here. Change an answer once and every new reply uses it."
        action={isDirector ? <LinkButton href="/knowledge-base/import" variant="secondary" size="lg">Bring in from our website</LinkButton> : undefined}
      />

      <AddPanel label="Add an answer">
        <form action={createKnowledgeEntry} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 sm:col-span-1">
              <Label htmlFor="title">What it answers</Label>
              <Input id="title" name="title" placeholder="For example: weekday pickup times" required />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <Label htmlFor="category">Category</Label>
              <Select id="category" name="category" defaultValue="pickup_times">
                {Object.entries(KNOWLEDGE_CATEGORY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor="content">The answer</Label>
            <Textarea
              id="content"
              name="content"
              rows={4}
              placeholder="Write it exactly as you'd want it explained to a parent."
              required
            />
          </div>
          <SubmitButton pendingText="Saving..." className="w-full sm:w-auto">
            Save answer
          </SubmitButton>
        </form>
      </AddPanel>

      {(entries ?? []).length === 0 ? (
        <Card>
          <EmptyState
            title="Nothing here yet"
            description="Bring in the answers from your website, or start with 10 common ones and change them to match your camp."
            action={
              <form action={addStarterPack}>
                <SubmitButton pendingText="Adding..." variant="main" size="lg">Start with common answers</SubmitButton>
              </form>
            }
          />
        </Card>
      ) : (
        <AnswerList answers={(entries ?? []).map(({ id, title, content }) => ({ id, title, content }))} />
      )}
    </div>
  );
}
