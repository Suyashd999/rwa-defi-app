import type { ReactNode } from "react";
import { Info } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** Empty list / no-access pattern: what is missing and the next useful step. */
export function EmptyState({ title, description, action, className }: { title: string; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
        <Info className="size-5 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium">{title}</p>
        {description && <div className="max-w-md text-sm text-muted-foreground">{description}</div>}
        {action}
      </CardContent>
    </Card>
  );
}

/** Shown when AssetOnboarding is not part of the active deployment (spec 6.2). */
export function NotDeployedNotice({ className }: { className?: string }) {
  return (
    <EmptyState
      className={cn(className)}
      title="Asset onboarding is not deployed on this network"
      description="Switch to a network where AssetOnboarding is deployed (the local anvil chain 31337 in the demo)."
    />
  );
}
