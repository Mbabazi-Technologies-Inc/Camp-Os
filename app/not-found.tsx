import { LinkButton } from "@/components/ui/Button";
import { Problem } from "@/components/ui/Problem";

export default function NotFound() {
  return (
    <Problem title="We couldn't find that page" action={<LinkButton href="/dashboard" size="lg">Go to Today</LinkButton>}>
      It may have been deleted, or the link is out of date.
    </Problem>
  );
}
