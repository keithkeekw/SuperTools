import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { CircleAlertIcon } from 'lucide-react';
import loginHero from '@/assets/login-hero.webp';
import { getLoginBackgroundSettings } from '@/api';
import {
  forgetUsername,
  getRememberedUsername,
  rememberUsername,
  useAuth,
} from '@/auth/AuthContext';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

function destinationFromState(state: unknown): string {
  if (typeof state !== 'object' || state === null || !('from' in state)) {
    return '/';
  }

  const from = (state as { from?: unknown }).from;

  if (
    typeof from !== 'string' ||
    !from.startsWith('/') ||
    from.startsWith('//') ||
    from.startsWith('/login')
  ) {
    return '/';
  }

  return from;
}

export function LoginPage() {
  const { isAuthenticated, signIn } = useAuth();
  const location = useLocation();

  const [username, setUsername] = useState(getRememberedUsername);
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(() => getRememberedUsername().length > 0);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [backgroundSrc, setBackgroundSrc] = useState(loginHero);

  useEffect(() => {
    let cancelled = false;
    getLoginBackgroundSettings().then(
      (settings) => {
        if (cancelled) {
          return;
        }
        if (settings.custom) {
          setBackgroundSrc(
            `${settings.url}?v=${encodeURIComponent(
              settings.updatedAt ?? String(Date.now()),
            )}`,
          );
        }
      },
      () => {
        // Keep the bundled image when the setting cannot be loaded.
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const destination = destinationFromState(location.state);

  if (isAuthenticated) {
    return <Navigate to={destination} replace />;
  }

  function handleUsernameChange(value: string) {
    setUsername(value);
    setUsernameError(null);
    setFormError(null);
  }

  function handlePasswordChange(value: string) {
    setPassword(value);
    setPasswordError(null);
    setFormError(null);
  }

  function handleRememberChange(checked: boolean) {
    setRememberMe(checked);
    if (!checked) {
      forgetUsername();
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedUsername = username.trim();
    const nextUsernameError = trimmedUsername.length === 0 ? 'Enter your username.' : null;
    const nextPasswordError = password.length === 0 ? 'Enter your password.' : null;

    setUsernameError(nextUsernameError);
    setPasswordError(nextPasswordError);
    setFormError(null);

    if (nextUsernameError || nextPasswordError) {
      return;
    }

    setSubmitting(true);
    try {
      const signedIn = await signIn(trimmedUsername, password);
      if (!signedIn) {
        setFormError('Invalid username or password.');
        return;
      }

      if (rememberMe) {
        rememberUsername(trimmedUsername);
      } else {
        forgetUsername();
      }
    } catch {
      setFormError('Unable to reach the SuperTools server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-svh bg-background p-3 sm:p-4 lg:grid lg:grid-cols-2 lg:p-6">
      <section className="relative flex min-h-[42svh] overflow-hidden rounded-4xl lg:min-h-[calc(100svh-3rem)]">
        <img
          key={backgroundSrc}
          src={backgroundSrc}
          alt=""
          className="absolute inset-0 size-full object-cover object-[65%_50%]"
          onError={() => {
            if (backgroundSrc !== loginHero) {
              setBackgroundSrc(loginHero);
            }
          }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-linear-to-t from-slate-950/95 via-slate-950/55 to-slate-900/10"
        />
        <div className="relative z-10 mt-auto flex flex-col gap-0 p-7 text-slate-50 sm:p-10 lg:p-12">
          <h1 className="text-5xl font-bold tracking-tight text-slate-50 sm:text-6xl">
            Welcome
          </h1>
          <figure className="m-0 max-w-md">
            <blockquote className="m-0 text-base leading-relaxed text-slate-50/85 sm:text-lg">
              &ldquo;(The master of it) anticipates things that are difficult while they are easy,
              and does things that would become great while they are small.&rdquo;
            </blockquote>
            <figcaption className="mt-2 text-sm text-slate-50/70">
              &mdash; Lao Tzu
            </figcaption>
          </figure>
        </div>
      </section>

      <main className="flex items-center justify-center px-3 py-9 sm:px-6 sm:py-12 lg:min-h-[calc(100svh-3rem)] lg:px-10">
        <Card className="w-full max-w-sm bg-white dark:bg-card [--card-spacing:--spacing(6)]">
          <CardHeader className="gap-1.5">
            <span className="mb-2 font-title text-lg font-bold tracking-tight text-foreground">
              SuperTools
            </span>
            <CardTitle role="heading" aria-level={2} className="text-2xl font-bold tracking-tight">
              Sign In
            </CardTitle>
            <CardDescription>Enter your username and password to continue.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} noValidate>
              <FieldGroup className="gap-4">
                <Field data-invalid={usernameError ? true : undefined}>
                  <FieldLabel htmlFor="username">Username</FieldLabel>
                  <Input
                    id="username"
                    name="username"
                    type="text"
                    className="h-10"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="Enter your username"
                    value={username}
                    onChange={(event) => handleUsernameChange(event.target.value)}
                    required
                    aria-invalid={usernameError ? true : undefined}
                    aria-describedby={usernameError ? 'username-error' : undefined}
                  />
                  {usernameError && <FieldError id="username-error">{usernameError}</FieldError>}
                </Field>

                <Field data-invalid={passwordError ? true : undefined}>
                  <FieldLabel htmlFor="password">Password</FieldLabel>
                  <Input
                    id="password"
                    name="password"
                    type="password"
                    className="h-10"
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(event) => handlePasswordChange(event.target.value)}
                    required
                    aria-invalid={passwordError ? true : undefined}
                    aria-describedby={passwordError ? 'password-error' : undefined}
                  />
                  {passwordError && <FieldError id="password-error">{passwordError}</FieldError>}
                </Field>

                <Field orientation="horizontal">
                  <Checkbox
                    id="remember-me"
                    name="rememberMe"
                    checked={rememberMe}
                    onCheckedChange={(checked) => handleRememberChange(checked)}
                    title="Remember your username on this device; the password is never stored"
                  />
                  <FieldLabel
                    htmlFor="remember-me"
                    className="font-normal"
                    title="Remember your username on this device; the password is never stored"
                  >
                    Remember Me
                  </FieldLabel>
                </Field>

                {formError && (
                  <Alert variant="destructive">
                    <CircleAlertIcon />
                    <AlertTitle>Unable to Sign In</AlertTitle>
                    <AlertDescription>{formError}</AlertDescription>
                  </Alert>
                )}

                <Button type="submit" size="lg" className="h-10 w-full" disabled={submitting}>
                  {submitting ? 'Signing In…' : 'Sign In'}
                </Button>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
