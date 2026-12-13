import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Calendar, CheckCircle2, MapPin, Minus, Plus, Ticket } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../components/Alert';
import { createBooking, formatApiErrorMessage, getEvent } from '../lib/api';
import { formatDateTime, formatPaise, multiplyPaiseToFormatted } from '../lib/format';
import type { BookingResponse, EventResponse } from '../types/api';

export function EventDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const [event, setEvent] = useState<EventResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quantity, setQuantity] = useState<number>(1);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<BookingResponse | null>(null);

  const loadEvent = useCallback(async () => {
    if (!session || !id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await getEvent(session.token, id);
      setEvent(res.event);
      setQuantity((q) => Math.max(1, Math.min(q, Math.max(1, res.event.seatsAvailable))));
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [session, id]);

  useEffect(() => {
    void loadEvent();
  }, [loadEvent]);

  const handleBook = async (e: FormEvent) => {
    e.preventDefault();
    if (!session || !event) return;
    setBookingError(null);

    if (!Number.isInteger(quantity) || quantity < 1) {
      setBookingError('Ticket quantity must be a positive whole number.');
      return;
    }

    setBookingBusy(true);
    try {
      const res = await createBooking(session.token, { eventId: event.id, quantity });
      setConfirmedBooking(res.booking);
      setEvent((prev) =>
        prev
          ? {
              ...prev,
              seatsAvailable: Math.max(0, prev.seatsAvailable - res.booking.quantity),
            }
          : prev,
      );
      setQuantity(1);
    } catch (err) {
      setBookingError(formatApiErrorMessage(err));
      void loadEvent();
    } finally {
      setBookingBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4" aria-busy="true">
        <div className="h-6 w-32 animate-pulse rounded bg-slate-200" />
        <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (error || !event) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Link
          to="/events"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:text-indigo-700"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to events
        </Link>
        <Alert variant="error" message={error ?? 'Event not found.'} />
      </div>
    );
  }

  const isPast = new Date(event.startsAt).getTime() <= Date.now();
  const isSoldOut = event.seatsAvailable === 0;
  const bookingDisabled = isPast || isSoldOut || bookingBusy;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        to="/events"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:text-indigo-700"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to upcoming events
      </Link>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              {event.category}
            </span>
            <span className="font-mono text-xs text-slate-400">{event.code}</span>
          </div>

          {isPast ? (
            <span className="rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700">
              Event Passed
            </span>
          ) : isSoldOut ? (
            <span className="rounded-full bg-rose-100 px-3 py-1 text-xs font-semibold text-rose-800">
              Sold Out
            </span>
          ) : (
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
              {event.seatsAvailable} of {event.seatsTotal} seats available
            </span>
          )}
        </div>

        <h1 className="mt-4 text-2xl font-bold text-slate-900 sm:text-3xl">{event.name}</h1>

        <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-700 sm:grid-cols-2">
          <div className="flex items-center gap-2.5">
            <Calendar className="h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />
            <span>{formatDateTime(event.startsAt)}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <MapPin className="h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />
            <span>{event.venue}</span>
          </div>
        </div>

        {event.description && (
          <p className="mt-5 text-sm leading-relaxed text-slate-600">{event.description}</p>
        )}

        {confirmedBooking && (
          <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
              <div className="space-y-2 text-sm">
                <h2 className="font-bold text-emerald-900">Booking confirmed!</h2>
                <p>
                  Reserved <span className="font-semibold">{confirmedBooking.quantity}</span>{' '}
                  {confirmedBooking.quantity === 1 ? 'ticket' : 'tickets'} for{' '}
                  <span className="font-semibold">{confirmedBooking.eventName}</span>.
                </p>
                <p className="text-xs text-emerald-800">
                  Booking ID: <span className="font-mono">{confirmedBooking.id}</span> · Total:{' '}
                  <span className="font-semibold">{formatPaise(confirmedBooking.totalPricePaise)}</span>
                </p>
                <div className="pt-1">
                  <Link
                    to="/bookings"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                    Go to My Bookings
                  </Link>
                </div>
              </div>
            </div>
          </div>
        )}

        <form onSubmit={handleBook} noValidate className="mt-6 border-t border-slate-100 pt-6">
          {bookingError && (
            <div className="mb-4">
              <Alert variant="error" message={bookingError} />
            </div>
          )}

          {isPast ? (
            <Alert
              variant="info"
              message="This event has already started and can no longer be booked."
            />
          ) : isSoldOut ? (
            <Alert
              variant="info"
              message="All tickets for this event are currently sold out."
            />
          ) : (
            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <label htmlFor="ticket-quantity" className="block text-sm font-medium text-slate-700">
                  Ticket quantity
                </label>
                <div className="mt-2 inline-flex items-center rounded-lg border border-slate-300 bg-white">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    disabled={quantity <= 1 || bookingBusy}
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="p-2.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <input
                    id="ticket-quantity"
                    type="number"
                    min={1}
                    max={event.seatsAvailable}
                    value={quantity}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      if (Number.isNaN(val)) setQuantity(1);
                      else setQuantity(Math.max(1, Math.min(event.seatsAvailable, val)));
                    }}
                    className="w-16 border-x border-slate-200 py-2 text-center text-sm font-semibold text-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    disabled={quantity >= event.seatsAvailable || bookingBusy}
                    onClick={() => setQuantity((q) => Math.min(event.seatsAvailable, q + 1))}
                    className="p-2.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex flex-col items-start gap-3 sm:items-end">
                <div className="sm:text-right">
                  <p className="text-xs text-slate-500">
                    Total ({formatPaise(event.pricePaise)} × {quantity})
                  </p>
                  <p className="text-2xl font-bold text-slate-900">
                    {multiplyPaiseToFormatted(event.pricePaise, quantity)}
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={bookingDisabled}
                  className="w-full rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60 sm:w-auto"
                >
                  {bookingBusy ? 'Confirming booking...' : 'Confirm Booking'}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
