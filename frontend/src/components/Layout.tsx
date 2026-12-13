import { useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { CalendarDays, LogOut, Menu, Shield, Ticket, X } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';

export function Layout({ children }: { readonly children: ReactNode }) {
  const { session, isAuthenticated, isAdmin, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();

  const handleLogout = () => {
    logout('You have been logged out.');
    setMobileOpen(false);
    navigate('/login');
  };

  const navLinkClass = ({ isActive }: { readonly isActive: boolean }) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
      isActive
        ? 'bg-indigo-50 text-indigo-700'
        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link
              to={isAuthenticated ? '/events' : '/login'}
              className="flex items-center gap-2 text-lg font-bold tracking-tight text-slate-900"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
                <Ticket className="h-4 w-4" aria-hidden="true" />
              </span>
              <span>Gatherly</span>
            </Link>

            {isAuthenticated && (
              <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
                <NavLink to="/events" className={navLinkClass}>
                  <CalendarDays className="h-4 w-4" aria-hidden="true" />
                  Events
                </NavLink>
                <NavLink to="/bookings" className={navLinkClass}>
                  <Ticket className="h-4 w-4" aria-hidden="true" />
                  My Bookings
                </NavLink>
                {isAdmin && (
                  <NavLink to="/admin" className={navLinkClass}>
                    <Shield className="h-4 w-4" aria-hidden="true" />
                    Admin
                  </NavLink>
                )}
              </nav>
            )}
          </div>

          <div className="hidden items-center gap-3 md:flex">
            {isAuthenticated && session ? (
              <>
                <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs">
                  <span className="font-medium text-slate-700">{session.email}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-semibold ${
                      isAdmin
                        ? 'bg-indigo-100 text-indigo-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {session.role}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Log out
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  to="/login"
                  className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  Sign in
                </Link>
                <Link
                  to="/register"
                  className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  Create account
                </Link>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label="Toggle navigation"
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 md:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-3 md:hidden">
            {isAuthenticated && session ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2 text-xs text-slate-600">
                  <span>{session.email}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-800">
                    {session.role}
                  </span>
                </div>
                <nav className="flex flex-col gap-1">
                  <NavLink to="/events" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                    Events
                  </NavLink>
                  <NavLink to="/bookings" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                    My Bookings
                  </NavLink>
                  {isAdmin && (
                    <NavLink to="/admin" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                      Admin
                    </NavLink>
                  )}
                </nav>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Log out
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <Link
                  to="/login"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-center text-sm font-medium text-slate-700"
                >
                  Sign in
                </Link>
                <Link
                  to="/register"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg bg-indigo-600 px-3 py-2 text-center text-sm font-semibold text-white"
                >
                  Create account
                </Link>
              </div>
            )}
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
