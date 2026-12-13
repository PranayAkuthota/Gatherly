import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Edit3, Plus, PlusCircle, Trash2, Users } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../components/Alert';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  addEventSeats,
  ApiError,
  createEvent,
  deleteEvent,
  formatApiErrorMessage,
  listEvents,
  updateEvent,
} from '../lib/api';
import {
  formatDateTime,
  formatPaise,
  localDateTimeInputToIso,
  paiseToRupeesInput,
  rupeesToPaise,
  toLocalDateTimeInput,
} from '../lib/format';
import type { ApiErrorDetail, EventResponse, UpdateEventPayload } from '../types/api';

interface EventFormState {
  readonly code: string;
  readonly name: string;
  readonly venue: string;
  readonly category: string;
  readonly description: string;
  readonly startsAtLocal: string;
  readonly priceRupees: string;
  readonly seatsTotal: string;
}

const EMPTY_FORM: EventFormState = {
  code: '',
  name: '',
  venue: '',
  category: '',
  description: '',
  startsAtLocal: '',
  priceRupees: '0',
  seatsTotal: '50',
};

export function AdminPage() {
  const { session } = useAuth();
  const [events, setEvents] = useState<readonly EventResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [pageSuccess, setPageSuccess] = useState<string | null>(null);

  const [formMode, setFormMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [editingEvent, setEditingEvent] = useState<EventResponse | null>(null);
  const [formState, setFormState] = useState<EventFormState>(EMPTY_FORM);
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formDetails, setFormDetails] = useState<readonly ApiErrorDetail[]>([]);

  const [seatsTarget, setSeatsTarget] = useState<EventResponse | null>(null);
  const [additionalSeats, setAdditionalSeats] = useState('10');
  const [seatsBusy, setSeatsBusy] = useState(false);
  const [seatsError, setSeatsError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<EventResponse | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadEvents = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setPageError(null);
    try {
      const res = await listEvents(session.token);
      setEvents(res.events);
    } catch (err) {
      setPageError(formatApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const openCreateForm = () => {
    setFormMode('create');
    setEditingEvent(null);
    setFormState(EMPTY_FORM);
    setFormError(null);
    setFormDetails([]);
  };

  const openEditForm = (event: EventResponse) => {
    setFormMode('edit');
    setEditingEvent(event);
    setFormState({
      code: event.code,
      name: event.name,
      venue: event.venue,
      category: event.category,
      description: event.description ?? '',
      startsAtLocal: toLocalDateTimeInput(event.startsAt),
      priceRupees: paiseToRupeesInput(event.pricePaise),
      seatsTotal: String(event.seatsTotal),
    });
    setFormError(null);
    setFormDetails([]);
  };

  const handleSaveEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setFormError(null);
    setFormDetails([]);
    setPageSuccess(null);

    const pricePaise = rupeesToPaise(formState.priceRupees);
    if (pricePaise === null) {
      setFormError('Ticket price must be between ₹0 and ₹10,00,000 (up to 2 decimal places).');
      return;
    }

    const startsAtIso = localDateTimeInputToIso(formState.startsAtLocal);
    if (startsAtIso === null) {
      setFormError('Please provide a valid start date and time.');
      return;
    }

    setFormBusy(true);
    try {
      if (formMode === 'create') {
        const seatsTotal = Number(formState.seatsTotal);
        if (!Number.isSafeInteger(seatsTotal) || seatsTotal < 1) {
          setFormError('Total seats must be a positive whole number.');
          setFormBusy(false);
          return;
        }
        const res = await createEvent(session.token, {
          code: formState.code,
          name: formState.name,
          venue: formState.venue,
          category: formState.category,
          description: formState.description.trim() ? formState.description : null,
          startsAt: startsAtIso,
          pricePaise,
          seatsTotal,
        });
        setPageSuccess(`Created event "${res.event.name}" (${res.event.code}).`);
      } else if (formMode === 'edit' && editingEvent) {
        // Send only modified fields and never include seatsTotal/seatsAvailable (D-45).
        const payload: {
          code?: string;
          name?: string;
          venue?: string;
          category?: string;
          description?: string | null;
          startsAt?: string;
          pricePaise?: number;
        } = {};
        if (formState.code.trim() !== editingEvent.code) payload.code = formState.code;
        if (formState.name.trim() !== editingEvent.name) payload.name = formState.name;
        if (formState.venue.trim() !== editingEvent.venue) payload.venue = formState.venue;
        if (formState.category.trim() !== editingEvent.category) payload.category = formState.category;

        const nextDesc = formState.description.trim() || null;
        if (nextDesc !== editingEvent.description) payload.description = nextDesc;

        if (formState.startsAtLocal !== toLocalDateTimeInput(editingEvent.startsAt)) {
          payload.startsAt = startsAtIso;
        }
        if (String(pricePaise) !== editingEvent.pricePaise) {
          payload.pricePaise = pricePaise;
        }

        if (Object.keys(payload).length === 0) {
          setFormError('No fields were changed.');
          setFormBusy(false);
          return;
        }

        const res = await updateEvent(session.token, editingEvent.id, payload as UpdateEventPayload);
        setPageSuccess(`Updated event "${res.event.name}".`);
      }

      setFormMode('closed');
      setEditingEvent(null);
      await loadEvents();
    } catch (err) {
      setFormError(formatApiErrorMessage(err));
      if (err instanceof ApiError && err.details.length > 0) {
        setFormDetails(err.details);
      }
    } finally {
      setFormBusy(false);
    }
  };

  const handleAddSeatsSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!session || !seatsTarget) return;
    setSeatsError(null);
    const parsed = Number(additionalSeats);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      setSeatsError('Additional seats must be a positive whole number.');
      return;
    }
    setSeatsBusy(true);
    try {
      const res = await addEventSeats(session.token, seatsTarget.id, parsed);
      setEvents((prev) => prev.map((ev) => (ev.id === res.event.id ? res.event : ev)));
      setPageSuccess(
        `Added ${parsed} seats to "${res.event.name}" (available: ${res.event.seatsAvailable}/${res.event.seatsTotal}).`,
      );
      setSeatsTarget(null);
    } catch (err) {
      setSeatsError(formatApiErrorMessage(err));
    } finally {
      setSeatsBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!session || !deleteTarget) return;
    setDeleteBusy(true);
    setPageError(null);
    setPageSuccess(null);
    try {
      await deleteEvent(session.token, deleteTarget.id);
      setEvents((prev) => prev.filter((ev) => ev.id !== deleteTarget.id));
      setPageSuccess(`Deleted event "${deleteTarget.name}".`);
      setDeleteTarget(null);
    } catch (err) {
      setPageError(formatApiErrorMessage(err));
      setDeleteTarget(null);
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Admin Event Management
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Create upcoming events, update details, expand seat capacity, or remove unbooked events.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700"
        >
          <PlusCircle className="h-4 w-4" aria-hidden="true" />
          Create event
        </button>
      </div>

      {pageSuccess && <Alert variant="success" message={pageSuccess} />}
      {pageError && <Alert variant="error" message={pageError} />}

      {formMode !== 'closed' && (
        <section className="rounded-2xl border border-indigo-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">
              {formMode === 'create' ? 'Create New Event' : `Edit Event: ${editingEvent?.name}`}
            </h2>
            <button
              type="button"
              onClick={() => setFormMode('closed')}
              className="text-sm font-medium text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
          </div>

          <form onSubmit={handleSaveEvent} noValidate className="mt-4 space-y-4">
            {formError && <Alert variant="error" message={formError} details={formDetails} />}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="admin-code" className="block text-sm font-medium text-slate-700">
                  Event code
                </label>
                <input
                  id="admin-code"
                  type="text"
                  value={formState.code}
                  onChange={(e) => setFormState((s) => ({ ...s, code: e.target.value }))}
                  placeholder="EVT-2026-01"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="admin-category" className="block text-sm font-medium text-slate-700">
                  Category
                </label>
                <input
                  id="admin-category"
                  type="text"
                  value={formState.category}
                  onChange={(e) => setFormState((s) => ({ ...s, category: e.target.value }))}
                  placeholder="Music, Tech, Workshop..."
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="admin-name" className="block text-sm font-medium text-slate-700">
                  Event name
                </label>
                <input
                  id="admin-name"
                  type="text"
                  value={formState.name}
                  onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
                  placeholder="Indie Night Live"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="admin-venue" className="block text-sm font-medium text-slate-700">
                  Venue
                </label>
                <input
                  id="admin-venue"
                  type="text"
                  value={formState.venue}
                  onChange={(e) => setFormState((s) => ({ ...s, venue: e.target.value }))}
                  placeholder="City Amphitheatre"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="admin-starts" className="block text-sm font-medium text-slate-700">
                  Start date & time
                </label>
                <input
                  id="admin-starts"
                  type="datetime-local"
                  value={formState.startsAtLocal}
                  onChange={(e) => setFormState((s) => ({ ...s, startsAtLocal: e.target.value }))}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="admin-price" className="block text-sm font-medium text-slate-700">
                    Price (₹)
                  </label>
                  <input
                    id="admin-price"
                    type="text"
                    inputMode="decimal"
                    value={formState.priceRupees}
                    onChange={(e) => setFormState((s) => ({ ...s, priceRupees: e.target.value }))}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                {formMode === 'create' && (
                  <div>
                    <label htmlFor="admin-seats" className="block text-sm font-medium text-slate-700">
                      Total seats
                    </label>
                    <input
                      id="admin-seats"
                      type="number"
                      min={1}
                      value={formState.seatsTotal}
                      onChange={(e) => setFormState((s) => ({ ...s, seatsTotal: e.target.value }))}
                      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="admin-desc" className="block text-sm font-medium text-slate-700">
                Description (optional)
              </label>
              <textarea
                id="admin-desc"
                rows={2}
                value={formState.description}
                onChange={(e) => setFormState((s) => ({ ...s, description: e.target.value }))}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormMode('closed')}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={formBusy}
                className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {formBusy
                  ? 'Saving...'
                  : formMode === 'create'
                    ? 'Save event'
                    : 'Update event'}
              </button>
            </div>
          </form>
        </section>
      )}

      {seatsTarget && (
        <section className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-bold text-slate-900">
            Add seats for {seatsTarget.name}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Current inventory: {seatsTarget.seatsAvailable} available / {seatsTarget.seatsTotal} total
          </p>
          <form onSubmit={handleAddSeatsSubmit} noValidate className="mt-3 flex flex-wrap items-end gap-3">
            {seatsError && (
              <div className="w-full">
                <Alert variant="error" message={seatsError} />
              </div>
            )}
            <div>
              <label htmlFor="add-seats-input" className="block text-xs font-medium text-slate-700">
                Additional seats
              </label>
              <input
                id="add-seats-input"
                type="number"
                min={1}
                value={additionalSeats}
                onChange={(e) => setAdditionalSeats(e.target.value)}
                className="mt-1 w-32 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={seatsBusy}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {seatsBusy ? 'Adding...' : 'Confirm add seats'}
            </button>
            <button
              type="button"
              onClick={() => setSeatsTarget(null)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          </form>
        </section>
      )}

      {loading ? (
        <div className="h-48 animate-pulse rounded-2xl border border-slate-200 bg-white" aria-busy="true" />
      ) : events.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          No upcoming events yet. Click &ldquo;Create event&rdquo; to publish one.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">Event</th>
                  <th className="px-4 py-3">Schedule & Venue</th>
                  <th className="px-4 py-3">Price</th>
                  <th className="px-4 py-3">Seats</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-slate-900">{ev.name}</p>
                      <p className="text-xs text-slate-500">
                        <span className="font-mono">{ev.code}</span> · {ev.category}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-slate-600">
                      <p>{formatDateTime(ev.startsAt)}</p>
                      <p className="text-xs text-slate-500">{ev.venue}</p>
                    </td>
                    <td className="px-4 py-3.5 font-semibold text-slate-900">
                      {formatPaise(ev.pricePaise)}
                    </td>
                    <td className="px-4 py-3.5 text-slate-700">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        {ev.seatsAvailable} / {ev.seatsTotal}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditForm(ev)}
                          aria-label={`Edit ${ev.name}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSeatsTarget(ev);
                            setAdditionalSeats('10');
                            setSeatsError(null);
                          }}
                          aria-label={`Add seats to ${ev.name}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          Seats
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(ev)}
                          aria-label={`Delete ${ev.name}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete event?"
        description={
          deleteTarget
            ? `Delete "${deleteTarget.name}" (${deleteTarget.code})? Events with any existing or cancelled bookings cannot be deleted.`
            : ''
        }
        confirmLabel="Delete event"
        cancelLabel="Cancel"
        busy={deleteBusy}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!deleteBusy) setDeleteTarget(null);
        }}
      />
    </div>
  );
}
