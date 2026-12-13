import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogIn } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../components/Alert';
import { ApiError, formatApiErrorMessage, loginUser } from '../lib/api';
import type { ApiErrorDetail } from '../types/api';

interface LoginLocationState {
  readonly from?: string;
  readonly registeredEmail?: string;
  readonly successNotice?: string;
}

export function LoginPage() {
  const { authNotice, clearAuthNotice, setSessionFromLogin } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const state = (location.state as LoginLocationState | null) ?? null;

  const [email, setEmail] = useState(state?.registeredEmail ?? '');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<readonly ApiErrorDetail[]>([]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearAuthNotice();
    setErrorMessage(null);
    setErrorDetails([]);

    const details: ApiErrorDetail[] = [];
    if (!email.trim().includes('@')) {
      details.push({ field: 'email', message: 'Enter a valid email address.' });
    }
    if (password.length === 0) {
      details.push({ field: 'password', message: 'Password is required.' });
    }
    if (details.length > 0) {
      setErrorMessage('Please enter your email and password.');
      setErrorDetails(details);
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginUser({ email, password });
      setSessionFromLogin({ token: res.token, expiresAt: res.expiresAt, email });
      const target = state?.from && state.from !== '/login' ? state.from : '/events';
      navigate(target, { replace: true });
    } catch (err) {
      setErrorMessage(formatApiErrorMessage(err));
      if (err instanceof ApiError && err.details.length > 0) {
        setErrorDetails(err.details);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <LogIn className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Sign in to Gatherly</h1>
            <p className="text-sm text-slate-500">Access upcoming events and your bookings</p>
          </div>
        </div>

        <div className="mt-5 space-y-3">
          {state?.successNotice && <Alert variant="success" message={state.successNotice} />}
          {authNotice && <Alert variant="info" message={authNotice} />}
          {errorMessage && (
            <Alert variant="error" message={errorMessage} details={errorDetails} />
          )}
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-sm font-medium text-slate-700">
              Email address
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-sm font-medium text-slate-700">
              Password
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          New to Gatherly?{' '}
          <Link to="/register" className="font-semibold text-indigo-600 hover:text-indigo-700">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
