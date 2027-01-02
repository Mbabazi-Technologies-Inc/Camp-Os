/** Stays on the page after a copy, because the next email is already open. */
export function CopiedNotice({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="status" className="mb-5 rounded-2xl bg-accent-soft px-4 py-3 font-medium [overflow-wrap:anywhere]">
      {message}
    </p>
  );
}
