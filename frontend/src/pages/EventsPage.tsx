import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, MapPin, Search, SlidersHorizontal, Ticket } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../components/Alert';
import { formatApiErrorMessage, listEvents } from '../lib/api';
import { dateInputToIsoRange, formatDateTime, formatPaise, rupeesToPaise } from '../lib/format';
import type { EventResponse, EventSearchFilters } from '../types/api';

interface FilterFormState {
  readonly q: string;
  readonly category: string;
  readonly startsFromDate: string;
  readonly startsToDate: string;
  readonly minPriceRupees: string;
  readonly maxPriceRupees: string;
}

const EMPTY_FILTERS: FilterFormState = {
  q: '',
  category: '',
  startsFromDate: '',
  startsToDate: '',
  minPriceRupees: '',
  maxPriceRupees: '',
};

export function EventsPage() {
  const { session } = useAuth();
  const [form, setForm] = useState<FilterFormState>(EMPTY_FILTERS);
  const [events, setEvents] = useState<readonly EventResponse[]>([]);
  const [knownCategories, setKnownCategories] = useState<readonly string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadEvents = useCallback(
    async (filters: EventSearchFilters = {}) => {
      if (!session) return;
      setLoading(true);
      setError(null);
      try {
        const res = await listEvents(session.token, filters);
        setEvents(res.events);
        if (Object.keys(filters).length === 0) {
          const cats = Array.from(new Set(res.events.map((ev) => ev.category))).sort();
          setKnownCategories(cats);
        }
      } catch (err) {
        setError(formatApiErrorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [session],
  );

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const buildApiFilters = useCallback((): { filters?: EventSearchFilters; validationError?: string } => {
    const filters: {
      q?: string;
      category?: string;
      startsFrom?: string;
      startsTo?: string;
      minPricePaise?: string;
      maxPricePaise?: string;
    } = {};

    if (form.q.trim()) filters.q = form.q.trim();
    if (form.category.trim()) filters.category = form.category.trim();

    if (form.startsFromDate) {
      const iso = dateInputToIsoRange(form.startsFromDate, 'start');
      if (!iso) return { validationError: 'Start date filter is invalid.' };
      filters.startsFrom = iso;
    }
    if (form.startsToDate) {
      const iso = dateInputToIsoRange(form.startsToDate, 'end');
      if (!iso) return { validationError: 'End date filter is invalid.' };
      filters.startsTo = iso;
    }
    if (filters.startsFrom && filters.startsTo && filters.startsFrom > filters.startsTo) {
      return { validationError: 'From date must not be after To date.' };
    }

    if (form.minPriceRupees.trim()) {
      const paise = rupeesToPaise(form.minPriceRupees);
      if (paise === null) return { validationError: 'Minimum price must be a valid INR amount (e.g. 500 or 499.50).' };
      filters.minPricePaise = String(paise);
    }
    if (form.maxPriceRupees.trim()) {
      const paise = rupeesToPaise(form.maxPriceRupees);
      if (paise === null) return { validationError: 'Maximum price must be a valid INR amount (e.g. 2000).' };
      filters.maxPricePaise = String(paise);
    }
    if (
      filters.minPricePaise !== undefined &&
      filters.maxPricePaise !== undefined &&
      Number(filters.minPricePaise) > Number(filters.maxPricePaise)
    ) {
      return { validationError: 'Minimum price cannot exceed maximum price.' };
    }

    return { filters };
  }, [form]);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const { filters, validationError } = buildApiFilters();
    if (validationError) {
      setError(validationError);
      return;
    }
    void loadEvents(filters);
  };

  const handleClear = () => {
    setForm(EMPTY_FILTERS);
    void loadEvents({});
  };

  const hasActiveFilters = useMemo(
    () => Object.values(form).some((v) => v.trim().length > 0),
    [form],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Upcoming Events
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Browse live experiences, filter by category, date or price, and book instantly.
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSearch}
        noValidate
        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
      >
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          Search & Filters
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <label htmlFor="filter-q" className="block text-xs font-medium text-slate-700">
              Search name or venue
            </label>
            <div className="relative mt-1">
              <Search
                className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="filter-q"
                type="search"
                value={form.q}
                onChange={(e) => setForm((f) => ({ ...f, q: e.target.value }))}
                placeholder="Jazz, Arena, Tech..."
                className="block w-full rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="filter-category" className="block text-xs font-medium text-slate-700">
              Category
            </label>
            <input
              id="filter-category"
              list="event-category-options"
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              placeholder="All categories"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
            <datalist id="event-category-options">
              {knownCategories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>

          <div>
            <label htmlFor="filter-from" className="block text-xs font-medium text-slate-700">
              From date
            </label>
            <input
              id="filter-from"
              type="date"
              value={form.startsFromDate}
              onChange={(e) => setForm((f) => ({ ...f, startsFromDate: e.target.value }))}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="filter-to" className="block text-xs font-medium text-slate-700">
              To date
            </label>
            <input
              id="filter-to"
              type="date"
              value={form.startsToDate}
              onChange={(e) => setForm((f) => ({ ...f, startsToDate: e.target.value }))}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="filter-min-price" className="block text-xs font-medium text-slate-700">
                Min ₹
              </label>
              <input
                id="filter-min-price"
                type="text"
                inputMode="decimal"
                value={form.minPriceRupees}
                onChange={(e) => setForm((f) => ({ ...f, minPriceRupees: e.target.value }))}
                placeholder="0"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="filter-max-price" className="block text-xs font-medium text-slate-700">
                Max ₹
              </label>
              <input
                id="filter-max-price"
                type="text"
                inputMode="decimal"
                value={form.maxPriceRupees}
                onChange={(e) => setForm((f) => ({ ...f, maxPriceRupees: e.target.value }))}
                placeholder="Any"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClear}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Clear filters
            </button>
          )}
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
          >
            Apply filters
          </button>
        </div>
      </form>

      {error && <Alert variant="error" message={error} />}

      {loading ? (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-60 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            />
          ))}
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <Ticket className="mx-auto h-10 w-10 text-slate-300" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">No upcoming events found</h2>
          <p className="mt-1 text-sm text-slate-500">
            {hasActiveFilters
              ? 'Try clearing or widening your search filters.'
              : 'Check back soon for newly announced events.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {events.map((event) => {
            const isSoldOut = event.seatsAvailable === 0;
            const isLowSeats = !isSoldOut && event.seatsAvailable <= Math.max(5, Math.floor(event.seatsTotal * 0.15));

            return (
              <article
                key={event.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-indigo-200 hover:shadow-md"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                      {event.category}
                    </span>
                    <span className="font-mono text-xs text-slate-400">{event.code}</span>
                  </div>

                  <h2 className="mt-3 text-lg font-bold text-slate-900">{event.name}</h2>

                  <div className="mt-3 space-y-1.5 text-sm text-slate-600">
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                      <span>{formatDateTime(event.startsAt)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                      <span>{event.venue}</span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 border-t border-slate-100 pt-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-slate-500">Ticket price</p>
                      <p className="text-lg font-bold text-slate-900">
                        {formatPaise(event.pricePaise)}
                      </p>
                    </div>
                    {isSoldOut ? (
                      <span className="rounded-full bg-rose-100 px-3 py-1 text-xs font-semibold text-rose-800">
                        Sold Out
                      </span>
                    ) : (
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          isLowSeats
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {event.seatsAvailable} / {event.seatsTotal} left
                      </span>
                    )}
                  </div>

                  <Link
                    to={`/events/${event.id}`}
                    className={`mt-4 block w-full rounded-lg px-4 py-2 text-center text-sm font-semibold transition ${
                      isSoldOut
                        ? 'border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        : 'bg-indigo-600 text-white hover:bg-indigo-700'
                    }`}
                  >
                    {isSoldOut ? 'View Details' : 'View Details & Book'}
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
