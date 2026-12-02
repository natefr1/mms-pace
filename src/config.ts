// Hard-coded backend for MMS Pace. The publishable key is designed to ship inside apps:
// row-level security on every table is what keeps each driver's data private.
export const SUPABASE_URL = 'https://enzmorrjfuicdbakayoh.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_F-qaAv9KAo6xShE6OZpcdA_MwnT3fZV';

// usernames become fake emails so Supabase Auth works with just user + password
export const USER_DOMAIN = 'users.mmspace.app';
