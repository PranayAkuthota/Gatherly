import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, MapPin, Ticket } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../components/Alert';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { cancelBooking, formatApiErrorMessage, listMyBookings } from '../lib/api';
import { formatDateTime, formatPaise } from '../lib/format';
import type { BookingResponse } from '../types/api';

export function MyBookingsPage() {
  const { session } = useAuth();
  const [bookings, setBookings] = useState<readonly BookingResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<BookingResponse | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);

  const loadBookings = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const res = await listMyBookings(session.token);
      setBookings(res.bookings);
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  const handleConfirmCancel = async () => {
    if (!session || !cancelTarget) return;
    setCancelBusy(true);
    setError(null);
    setSuccessNotice(null);
    try {
      const res = await cancelBooking(session.token, cancelTarget.id);
      setBookings((prev) => prev.map((b) => (b.id === res.booking.id ? res.booking : b)));
      setSuccessNotice(
        `Cancelled ${res.booking.quantity} ${res.booking.quantity === 1 ? 'ticket' : 'tickets'} for ${res.booking.eventName}.`,
      );
      setCancelTarget(null);
    } catch (err) {
      setError(formatApiErrorMessage(err));
      setCancelTarget(null);
      void loadBookings();
    } finally {
      setCancelBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            My Bookings
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            View your ticket snapshots or cancel upcoming reservations before the event starts.
          </p>
        </div>
        <Link
          to="/events"
          className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Browse events
        </Link>
      </div>

      {successNotice && <Alert variant="success" message={successNotice} />}
      {error && <Alert variant="error" message={error} />}

      {loading ? (
        <div className="space-y-4" aria-busy="true">
          {[1, 2].map((n) => (
            <div key={n} className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ))}
        </div>
      ) : bookings.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <Ticket className="mx-auto h-10 w-10 text-slate-300" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">No bookings yet</h2>
          <p className="mt-1 text-sm text-slate-500">
            Explore upcoming events and reserve your first tickets.
          </p>
          <Link
            to="/events"
            className="mt-5 inline-flex rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Browse upcoming events
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {bookings.map((booking) => {
            const isConfirmed = booking.status === 'CONFIRMED';
            const isPast = new Date(booking.eventStartsAt).getTime() <= Date.now();
            const canCancel = isConfirmed && !isPast;

            return (
              <article
                key={booking.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
              >
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          isConfirmed
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {booking.status}
                      </span>
                      <span className="font-mono text-xs text-slate-400">{booking.id}</span>
                    </div>

                    <h2 className="text-lg font-bold text-slate-900">
                      <Link to={`/events/${booking.eventId}`} className="hover:text-indigo-600">
                        {booking.eventName}
                      </Link>
                    </h2>

                    <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="h-4 w-4 text-slate-400" aria-hidden="true" />
                        {formatDateTime(booking.eventStartsAt)}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-4 w-4 text-slate-400" aria-hidden="true" />
                        {booking.eventVenue}
                      </span>
                    </div>

                    <p className="text-xs text-slate-500">
                      Booked {formatDateTime(booking.bookedAt)}
                      {booking.cancelledAt ? ` · Cancelled ${formatDateTime(booking.cancelledAt)}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-row items-center justify-between gap-4 border-t border-slate-100 pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                    <div className="sm:text-right">
                      <p className="text-xs text-slate-500">
                        {booking.quantity} × {formatPaise(booking.unitPricePaise)}
                      </p>
                      <p className="text-xl font-bold text-slate-900">
                        {formatPaise(booking.totalPricePaise)}
                      </p>
                    </div>

                    {canCancel ? (
                      <button
                        type="button"
                        onClick={() => setCancelTarget(booking)}
                        className="rounded-lg border border-rose-300 bg-white px-3.5 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        Cancel booking
                      </button>
                    ) : isConfirmed && isPast ? (
                      <span className="text-xs font-medium text-slate-500">Event started</span>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={cancelTarget !== null}
        title="Cancel this booking?"
        description={
          cancelTarget
            ? `Are you sure you want to cancel your booking for ${cancelTarget.eventName} (${cancelTarget.quantity} ${cancelTarget.quantity === 1 ? 'ticket' : 'tickets'})? Seats will be released immediately.`
            : ''
        }
        confirmLabel="Confirm cancellation"
        cancelLabel="Keep booking"
        busy={cancelBusy}
        onConfirm={() => void handleConfirmCancel()}
        onCancel={() => {
          if (!cancelBusy) setCancelTarget(null);
        }}
      />
    </div>
  );
}
