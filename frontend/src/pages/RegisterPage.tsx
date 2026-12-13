import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import { Alert } from '../components/Alert';
import { ApiError, formatApiErrorMessage, registerUser } from '../lib/api';
import type { ApiErrorDetail } from '../types/api';

function validateRegistrationForm(name: string, email: string, password: string): ApiErrorDetail[] {
  const details: ApiErrorDetail[] = [];
  const trimmedName = name.trim();
  if ([...trimmedName].length === 0 || [...trimmedName].length > 100) {
    details.push({ field: 'name', message: 'Name must be between 1 and 100 characters.' });
  }
  const trimmedEmail = email.trim().toLowerCase();
  const atParts = trimmedEmail.split('@');
  if (
    trimmedEmail.length === 0 ||
    /\s/.test(trimmedEmail) ||
    atParts.length !== 2 ||
    !atParts[0] ||
    !atParts[1]?.includes('.')
  ) {
    details.push({ field: 'email', message: 'Enter a valid email address.' });
  }
  const utf8Bytes = new TextEncoder().encode(password).length;
  if (password.trim().length === 0 || [...password].length < 8 || utf8Bytes > 72) {
    details.push({
      field: 'password',
      message: 'Password must be 8+ characters, at most 72 UTF-8 bytes, and not only whitespace.',
    });
  }
  return details;
}

export function RegisterPage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<readonly ApiErrorDetail[]>([]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setErrorDetails([]);

    const clientErrors = validateRegistrationForm(name, email, password);
    if (clientErrors.length > 0) {
      setErrorMessage('Please correct the highlighted fields.');
      setErrorDetails(clientErrors);
      return;
    }

    setSubmitting(true);
    try {
      await registerUser({ name, email, password });
      navigate('/login', {
        state: {
          registeredEmail: email.trim().toLowerCase(),
          successNotice: 'Account created successfully. Please sign in to continue.',
        },
      });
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
            <UserPlus className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Create your Gatherly account</h1>
            <p className="text-sm text-slate-500">Book live events and manage your tickets</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
          {errorMessage && (
            <Alert variant="error" message={errorMessage} details={errorDetails} />
          )}

          <div>
            <label htmlFor="reg-name" className="block text-sm font-medium text-slate-700">
              Full name
            </label>
            <input
              id="reg-name"
              name="name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Alice Sharma"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-sm font-medium text-slate-700">
              Email address
            </label>
            <input
              id="reg-email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alice@example.com"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="reg-password" className="block text-sm font-medium text-slate-700">
              Password
            </label>
            <input
              id="reg-password"
              name="password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby="reg-password-hint"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
            <p id="reg-password-hint" className="mt-1 text-xs text-slate-500">
              At least 8 characters and at most 72 bytes. Spaces are preserved as typed.
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {submitting ? 'Creating account...' : 'Create account'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-indigo-600 hover:text-indigo-700">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
