// Единственный клиент Supabase на весь веб. Все запросы к базе идут через src/api.ts.
import { createClient } from '@supabase/supabase-js';
import { environment } from './config';

export const supabase = createClient(environment.supabaseUrl, environment.publishableKey, {
  auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true },
});
