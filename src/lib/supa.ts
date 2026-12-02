import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL, USER_DOMAIN } from '../config';

export const online = !!(SUPABASE_URL && SUPABASE_KEY);

export const supa: SupabaseClient | null = online
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
    })
  : null;

export const cleanUser = (u: string) => u.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '');
export const userEmail = (u: string) => `${cleanUser(u)}@${USER_DOMAIN}`;
