/** The result of what someone just did, or what went wrong. */
export function Notice({ notice, error }: { notice?: string; error?: string }) {
  return (
    <>
      {notice && <p role="status" className="mb-5 rounded-2xl bg-surface px-4 py-3 font-medium">{notice}</p>}
      {error && <p role="alert" className="mb-5 rounded-2xl bg-danger-soft px-4 py-3 font-medium text-danger">{error}</p>}
    </>
  );
}
