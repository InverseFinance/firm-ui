import type { LucideIcon } from "lucide-react";

/** A dashboard section's heading: icon chip + title. */
export function SectionTitle({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
      <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-4" />
      </span>
      {children}
    </h2>
  );
}
