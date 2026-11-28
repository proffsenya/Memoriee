import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { isAxiosError } from 'axios';
import { login, register } from '../../shared/api/auth';
import apiClient from '../../shared/api/apiClient';

interface User {
  id: string;
  name: string;
  email: string;
}

interface UserState {
  user: User | null;
  loading: boolean;
}

const initialState: UserState = {
  user: null,
  loading: true,
};

export const registerUser = createAsyncThunk<User, { name: string; email: string; password: string }, { rejectValue: string }>(
  'user/register',
  async ({ name, email, password }, { rejectWithValue }) => {
    try {
      const res = await register(name, email, password);
      localStorage.setItem('token', res.data.token);
      return res.data.user;
    } catch (error) {
      if (isAxiosError<{ error?: string }>(error) && error.response?.status === 400 &&
          error.response.data?.error === 'Email already exists') {
        return rejectWithValue('Этот email уже зарегистрирован');
      }
      return rejectWithValue('Не удалось зарегистрироваться. Попробуйте ещё раз.');
    }
  }
);

export const loginUser = createAsyncThunk<User, { email: string; password: string }, { rejectValue: string }>(
  'user/login',
  async ({ email, password }, { rejectWithValue }) => {
    try {
      const res = await login(email, password);
      localStorage.setItem('token', res.data.token);
      return res.data.user;
    } catch (error) {
      return rejectWithValue(isAxiosError(error) && error.response?.status === 401
        ? 'Неверный email или пароль'
        : 'Не удалось войти. Попробуйте ещё раз.');
    }
  }
);

export const fetchMe = createAsyncThunk('user/fetchMe', async () => {
  const res = await apiClient.get('/auth/me');
  return res.data;
});

export const logout = createAsyncThunk('user/logout', async () => {
  localStorage.removeItem('token');
  return null;
});

// Alias for convenience
export const logoutUser = logout;

const userSlice = createSlice({
  name: 'user',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(registerUser.pending, (state) => { state.loading = true; })
      .addCase(registerUser.fulfilled, (state, action) => { state.loading = false; state.user = action.payload; })
      .addCase(registerUser.rejected, (state) => { state.loading = false; })
      .addCase(loginUser.pending, (state) => { state.loading = true; })
      .addCase(loginUser.fulfilled, (state, action) => { state.loading = false; state.user = action.payload; })
      .addCase(loginUser.rejected, (state) => { state.loading = false; })
      .addCase(fetchMe.pending, (state) => { state.loading = true; })
      .addCase(fetchMe.fulfilled, (state, action) => { state.loading = false; state.user = action.payload; })
      .addCase(fetchMe.rejected, (state) => { state.loading = false; state.user = null; })
      .addCase(logout.fulfilled, (state) => { state.user = null; state.loading = false; });
  },
});

export default userSlice.reducer;
