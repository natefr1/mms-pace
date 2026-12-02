// Hard-coded backend for MMS Pace. The publishable/anon key is meant to ship inside apps;
// row-level security on the database is what keeps each user's data private.
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
export const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

// usernames become fake emails so Supabase Auth works with just user + password
export const USER_DOMAIN = 'users.mmspace.app';
