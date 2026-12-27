import { Search } from "lucide-react";

// GET form - submits ?q= to the current page, server filters the list.
export function SearchBox({
  placeholder,
  defaultValue,
}: {
  placeholder: string;
  defaultValue?: string;
}) {
  return (
    <form method="GET" className="relative mb-5">
      <Search
        size={20}
        aria-hidden
        className="absolute left-4 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
      />
      <input
        type="search"
        aria-label={placeholder.replace(/\.+$/, "")}
        name="q"
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="h-13 w-full rounded-full border border-primary/30 bg-surface pl-12 pr-5 text-base text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary"
      />
    </form>
  );
}
