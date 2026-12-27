import type { Metadata } from "next";
import { Clause, DraftLabel, PublicPage } from "@/components/PublicPage";
import { TRIAL_DAYS } from "@/lib/billing";
import { brand } from "@/lib/brand";

export const metadata: Metadata = { title: "Terms" };

export default function TermsPage() {
  return (
    <PublicPage title="Terms">
      <DraftLabel />
      <p className="mt-6">These terms are between your camp and {brand.company.name}. By using {brand.name}, your camp agrees to them.</p>
      <Clause title="What it does">
        <p>
          {brand.name} sorts your camp&apos;s email and prepares replies from the answers you give it. It never sends email to
          families. Someone at your camp reads each reply and decides what to do with it.
        </p>
      </Clause>
      <Clause title="Check every reply">
        <p>
          Replies are written by AI and can be wrong. Your camp is responsible for what it sends. Don&apos;t rely on {brand.name} for
          emergencies, medical decisions or anything a child&apos;s safety depends on.
        </p>
      </Clause>
      <Clause title="Your part">
        <ul>
          <li>Only add information your camp is allowed to have and share with us.</li>
          <li>Keep sign-ins private, and remove people who leave.</li>
          <li>Don&apos;t use it to break the law, or to try to reach another camp&apos;s records.</li>
        </ul>
      </Clause>
      <Clause title="Trial and payment">
        <p>
          The first {TRIAL_DAYS} days are free, with no card. After that, your camp needs a plan to keep adding and changing things. Without
          one, you can still read what&apos;s there. Plans renew until you cancel, which you can do in Settings at any time.
        </p>
      </Clause>
      <Clause title="Your information">
        <p>
          Your camp&apos;s information stays yours. We use it only to run {brand.name} for you, as the Privacy page explains. A
          director can delete the camp and all its records in Settings.
        </p>
      </Clause>
      <Clause title="If something goes wrong">
        <p>
          We work to keep {brand.name} running and your information safe, but we can&apos;t promise it will never fail. The limits on
          what either of us owes the other will be set out here after legal review.
        </p>
      </Clause>
      <Clause title="Changes and questions">
        <p>We&apos;ll tell directors before a change that matters. Questions go to {brand.supportEmail}. The law of Ontario applies.</p>
      </Clause>
    </PublicPage>
  );
}
