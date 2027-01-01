import type { Metadata } from "next";
import { Clause, DraftLabel, PublicPage } from "@/components/PublicPage";
import { brand } from "@/lib/brand";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <PublicPage title="Privacy">
      <DraftLabel />
      <p className="mt-6">
        {brand.name} is made by {brand.company.name} in Ontario, Canada. Camps use it to sort their email and prepare replies. The
        camp decides what goes in, and it stays the camp&apos;s information. We look after it for them.
      </p>
      <Clause title="It never sends email to families">
        <p>
          {brand.name} never sends a reply for a camp. It prepares one, and a person at the camp reads it and sends it
          themselves. We do email the people who sign in, for example to reset a password.
        </p>
      </Clause>
      <Clause title="What we keep">
        <ul>
          <li>Emails the camp pastes, connects or forwards, and the replies prepared for them.</li>
          <li>The camp&apos;s answers, tasks, group bookings, team chat, and the family, camper and staff records it adds.</li>
          <li>The name, email and sign-in of each person who uses it, and who approved each reply.</li>
        </ul>
      </Clause>
      <Clause title="What the AI sees">
        <p>To write a reply, we send OpenAI the email, its subject, the sender&apos;s name and the camp&apos;s own answers that fit.</p>
        <p>
          First, we check each email on our own server for a family&apos;s health, payment or incident details, and
          for money troubles such as a lost job or their income. When we find
          them, that email isn&apos;t sent to OpenAI, and the camp replies personally. The check looks for known words and
          phrases, so it will miss some emails, most often money worries put in other words. Camper, family and staff records and team chat are never sent to OpenAI.
        </p>
        <p>
          OpenAI doesn&apos;t use what we send to train its models. We ask it not to store the emails or replies. It can keep
          logs for up to 30 days to check for misuse, or longer if the law requires it or to prevent harm.
        </p>
      </Clause>
      <Clause title="Companies that help us run it">
        <ul>
          <li>Supabase stores the database, in Canada (ca-central-1, Montreal).</li>
          <li>Vercel runs the app.</li>
          <li>OpenAI writes the replies.</li>
          <li>Postmark receives email, if the camp forwards it to us.</li>
          <li>Google, if the camp connects Gmail or Google Calendar.</li>
          <li>Apple, Google, Microsoft or Mozilla pass on notifications, if someone turns them on. These never include email or message text.</li>
          <li>Stripe takes payment. We never see or store card numbers.</li>
        </ul>
        <p>Apart from the database, these companies may handle information outside Canada, including in the United States.</p>
      </Clause>
      <Clause title="Who can see it">
        <p>
          Only people the camp has invited. Families&apos; emails are open only to directors and the staff they choose. One camp can&apos;t see another&apos;s records, and the database itself enforces that.
          The keys to a connected Google account can&apos;t be read by anyone who signs in.
        </p>
      </Clause>
      <Clause title="How long we keep it">
        <p>
          Until the camp deletes it. A director can have the text of private emails removed 30 days, 90 days or a year after
          they&apos;re dealt with. A director can also delete the whole camp in Settings, which removes every record and sign-in
          straight away. Backup copies held by our database provider are replaced over time.
        </p>
      </Clause>
      <Clause title="If you're a parent">
        <p>
          Ask your camp first: they can show, correct or delete what they hold about your family. If you need us, write to{" "}
          {brand.supportEmail}. You can also contact the Office of the Privacy Commissioner of Canada.
        </p>
      </Clause>
    </PublicPage>
  );
}
