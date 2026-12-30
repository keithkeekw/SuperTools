import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

function SkeletonHeading() {
  return (
    <div className="mb-6 space-y-2">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-4 w-full max-w-sm" />
    </div>
  );
}

function SkeletonCards() {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {Array.from({ length: 2 }, (_, index) => (
        <Card key={index}>
          <CardHeader className="gap-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3.5 w-52 max-w-full" />
          </CardHeader>
          <CardContent className="space-y-2">
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-4 w-44 max-w-full" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function DashboardSkeleton({ showHeading = true }: { showHeading?: boolean }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading Dashboard…</span>
      {showHeading && <SkeletonHeading />}
      <SkeletonCards />
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <SkeletonHeading />
      <SkeletonCards />
    </div>
  );
}
