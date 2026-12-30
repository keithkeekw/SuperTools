import { Link } from 'react-router-dom';
import { ArrowLeftIcon, FileQuestionIcon, PackageXIcon, SettingsIcon } from 'lucide-react';
import { FlickeringGrid } from '@/components/ui/flickering-grid';

const primaryActionClass =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground no-underline transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-hidden';

const secondaryActionClass =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-semibold text-foreground no-underline transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-hidden';

export default function NotFoundPage({ disabledAppName }: { disabledAppName?: string }) {
  const isDisabledApp = disabledAppName !== undefined;
  const description = isDisabledApp
    ? `\u201c${disabledAppName}\u201d is currently disabled. Enable it in Settings to open it again.`
    : 'The page you are looking for does not exist. Check the address or head back to your workspace.';

  return (
    <section className="relative flex min-h-[calc(100svh-9rem)] w-full items-center overflow-hidden py-8">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black_38%,transparent_92%)]"
      >
        <FlickeringGrid
          squareSize={3}
          gridGap={6}
          flickerChance={0.2}
          color="#3b82f6"
          maxOpacity={0.2}
          className="size-full"
        />
      </div>

      <div className="relative z-10 grid w-full items-center gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)] lg:gap-10">
        <div className="order-2 max-w-2xl lg:order-1">
          <span className="inline-flex items-center gap-2 rounded-full border border-destructive/25 bg-destructive/10 px-3 py-1 text-xs font-semibold tracking-wide text-destructive">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-destructive" />
            Error 404
          </span>

          <div className="mt-6 flex items-center gap-3">
            <span className="ml-1 flex size-12 shrink-0 items-center justify-center rounded-2xl bg-card text-primary ring-1 ring-border">
              {isDisabledApp ? (
                <PackageXIcon className="size-6" strokeWidth={1.75} />
              ) : (
                <FileQuestionIcon className="size-6" strokeWidth={1.75} />
              )}
            </span>
            <span className="text-sm font-medium text-muted-foreground">
              {isDisabledApp ? 'Disabled App' : 'Unknown Page'}
            </span>
          </div>

          <h1 className="mt-5 text-3xl font-bold tracking-tight text-balance sm:text-4xl lg:text-5xl">
            Page Not Found
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground text-pretty">
            {description}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            {isDisabledApp ? (
              <>
                <Link to="/settings" className={primaryActionClass}>
                  <SettingsIcon className="size-4" />
                  Open Settings
                </Link>
                <Link to="/" className={secondaryActionClass}>
                  <ArrowLeftIcon className="size-4" />
                  Back to Dashboard
                </Link>
              </>
            ) : (
              <Link to="/" className={primaryActionClass}>
                <ArrowLeftIcon className="size-4" />
                Back to Dashboard
              </Link>
            )}
          </div>
        </div>

        <div
          aria-hidden="true"
          className="order-1 mx-auto flex h-44 w-full max-w-md items-center justify-center sm:h-64 lg:order-2 lg:h-[430px] lg:max-w-none"
        >
          <div className="relative flex items-center justify-center">
            <span className="relative z-10 font-title text-[10rem] leading-none font-bold tracking-tighter text-primary select-none sm:text-[13rem] lg:text-[15rem] xl:text-[17rem]">
              404
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
