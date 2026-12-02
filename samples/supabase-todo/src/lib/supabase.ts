import { createClient } from '@supabase/supabase-js';

// Anon anahtarı tarayıcıya gider; tablolara erişimi satır güvenliği kuralları sınırlar.
export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);
