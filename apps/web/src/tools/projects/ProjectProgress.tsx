import { cn } from '@/lib/utils';

export function ProjectProgress({
  value,
  className,
}: {
  value: number;
  className?: string;
}) {
  const progress = Math.min(100, Math.max(0, Math.round(value)));
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div className="h-2 min-w-20 flex-1 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            'h-full rounded-full transition-[width]',
            progress >= 100 ? 'bg-success' : 'bg-primary',
          )}
          style={{ width: `${progress}%` }}
        />
      </div>
      <span className="w-10 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
        {progress}%
      </span>
    </div>
  );
}
