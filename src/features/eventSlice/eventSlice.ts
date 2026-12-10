import { createSlice, createAsyncThunk, isAnyOf } from '@reduxjs/toolkit';
import { isAxiosError } from 'axios';
import apiClient from '../../shared/api/apiClient';
import type { CreateEventDTO, CreatePlanPurchaseDTO, Event } from '../../entities/event/types';

interface EventState {
  currentEvent: Event | null;
  events: Event[];
  loading: boolean;
  error: string | null;
}

const initialState: EventState = {
  currentEvent: null,
  events: [],
  loading: false,
  error: null,
};

export const createEvent = createAsyncThunk<Event, CreateEventDTO, { rejectValue: string }>(
  'event/createEvent',
  async (dto, { rejectWithValue }) => {
    try {
      const res = await apiClient.post<Event>('/events', dto);
      return res.data;
    } catch (error) {
      const response = isAxiosError<{ code?: string; error?: string }>(error) ? error.response?.data : undefined;
      if (response?.code === 'INVALID_EVENT_DATE' && typeof response.error === 'string') {
        return rejectWithValue(response.error);
      }
      throw error;
    }
  }
);

type PlanPurchaseError = { error: string; code?: string; eventIndex?: number };

export const createPlanPurchase = createAsyncThunk<{ events: Event[] }, CreatePlanPurchaseDTO, { rejectValue: PlanPurchaseError }>(
  'event/createPlanPurchase',
  async (purchase, { rejectWithValue }) => {
    try {
      const { data } = await apiClient.post<{ events: Event[] }>('/events/plan-purchases', purchase);
      return data;
    } catch (error) {
      const data = isAxiosError<PlanPurchaseError>(error) ? error.response?.data : undefined;
      return rejectWithValue(typeof data?.error === 'string' ? data : { error: 'Не удалось оформить тариф. Попробуйте ещё раз.' });
    }
  },
);

export const fetchEvent = createAsyncThunk('event/fetchEvent', async (id: string) => {
  const res = await apiClient.get(`/events/${id}`);
  return res.data;
});

export const fetchUserEvents = createAsyncThunk('event/fetchUserEvents', async () => {
  const res = await apiClient.get('/events');
  return res.data;
});

export const updateEvent = createAsyncThunk(
  'event/updateEvent',
  async ({ eventId, updates }: { eventId: string; updates: Partial<Event> }) => {
    const res = await apiClient.put(`/events/${eventId}`, updates);
    return res.data;
  }
);

export const topUpEventPhotos = createAsyncThunk(
  'event/topUpPhotos',
  async (
    { eventId, ...purchase }: { eventId: string; amount?: number; totalFrames?: number; requestId: string; code?: string },
    { rejectWithValue },
  ) => {
    try {
      const { data } = await apiClient.post<Event>('/events/' + eventId + '/photo-top-ups', purchase);
      return data;
    } catch (error) {
      return rejectWithValue(isAxiosError<{ error?: string }>(error)
        ? error.response?.data?.error ?? 'Не удалось пополнить лимит'
        : 'Не удалось пополнить лимит');
    }
  },
);

export const allocateEventReserve = createAsyncThunk(
  'event/allocateReserve',
  async (
    { eventId, ...allocation }: { eventId: string; amount: number; requestId: string; code?: string; expectedRecipients?: number },
    { rejectWithValue },
  ) => {
    try {
      const { data } = await apiClient.post<Event>('/events/' + eventId + '/reserve-allocations', allocation);
      return data;
    } catch (error) {
      return rejectWithValue(isAxiosError<{ error?: string }>(error)
        ? error.response?.data?.error ?? 'Не удалось распределить резерв'
        : 'Не удалось распределить резерв');
    }
  },
);

export const deleteEvent = createAsyncThunk('event/deleteEvent', async (eventId: string) => {
  await apiClient.delete(`/events/${eventId}`);
  return eventId;
});

const eventSlice = createSlice({
  name: 'event',
  initialState,
  reducers: {
    clearEvent: (state) => { state.currentEvent = null; state.error = null; },
  },
  extraReducers: (builder) => {
    builder
      .addCase(createEvent.pending, (state) => { state.loading = true; state.error = null; })
      .addCase(createEvent.fulfilled, (state, action) => {
        state.loading = false;
        state.currentEvent = action.payload;
        state.events = [action.payload, ...state.events];
      })
      .addCase(createEvent.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload ?? action.error.message ?? null;
      })
      .addCase(createPlanPurchase.pending, (state) => { state.loading = true; state.error = null; })
      .addCase(createPlanPurchase.fulfilled, (state, action) => {
        state.loading = false;
        const createdEvents = action.payload.events;
        const createdIds = new Set(createdEvents.map(event => event.id));
        state.currentEvent = createdEvents[0] ?? null;
        state.events = [...createdEvents, ...state.events.filter(event => !createdIds.has(event.id))];
      })
      .addCase(createPlanPurchase.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload?.error ?? action.error.message ?? null;
      })
      .addCase(fetchEvent.pending, (state) => { state.loading = true; })
      .addCase(fetchEvent.fulfilled, (state, action) => { state.loading = false; state.currentEvent = action.payload; })
      .addCase(fetchEvent.rejected, (state, action) => { state.loading = false; state.error = action.error.message ?? null; })
      .addCase(fetchUserEvents.pending, (state) => { state.loading = true; })
      .addCase(fetchUserEvents.fulfilled, (state, action) => { state.loading = false; state.events = action.payload; })
      .addCase(fetchUserEvents.rejected, (state, action) => { state.loading = false; state.error = action.error.message ?? null; })
      .addCase(updateEvent.fulfilled, (state, action) => {
        state.currentEvent = action.payload;
        state.events = state.events.map(e => e.id === action.payload.id ? action.payload : e);
      })
      .addCase(deleteEvent.fulfilled, (state, action) => {
        state.events = state.events.filter(e => e.id !== action.payload);
        if (state.currentEvent?.id === action.payload) state.currentEvent = null;
      })
      .addMatcher(isAnyOf(topUpEventPhotos.fulfilled, allocateEventReserve.fulfilled), (state, action) => {
        const event = action.payload;
        if (state.currentEvent?.id === event.id) state.currentEvent = event;
        state.events = state.events.map(item => item.id === event.id ? event : item);
      });
  },
});

export const { clearEvent } = eventSlice.actions;
export default eventSlice.reducer;
