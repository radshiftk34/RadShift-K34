import { createClient } from '@supabase/supabase-js';

// Safe environment variable loading without breaking if unconfigured
const rawUrl = import.meta.env.VITE_SUPABASE_URL || 'https://placeholder.supabase.co';
// Normalize URL by removing /rest/v1 trailing paths or trailing slashes if accidentally pasted from Supabase settings
export const supabaseUrl = rawUrl.replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
export const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'placeholder-anon-key';

export const isSupabaseConfigured = Boolean(
  import.meta.env.VITE_SUPABASE_URL &&
  import.meta.env.VITE_SUPABASE_ANON_KEY &&
  !import.meta.env.VITE_SUPABASE_URL.includes('your-project-id')
);

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

/**
 * Create an ephemeral non-persisting Supabase client (used when L3 Admin registers a new user
 * so the admin's active browser session is never overwritten).
 */
export function createEphemeralSupabaseClient() {
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export type UserRole = 'L1_VIEWER' | 'L2_HP' | 'L2_BANGAN' | 'L3_ADMIN';

export interface UserProfile {
  id: string;
  email: string;
  employeeId?: string;
  displayName: string;
  aliasCode: string;
  phone?: string;
  role: UserRole;
  status: 'pending' | 'approved' | 'rejected';
  slotNo?: number;
  telegramUserId?: number;
  lastLoginAt?: string;
  createdAt?: string;
  updatedAt?: string;
}
