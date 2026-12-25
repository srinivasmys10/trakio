// Compatibility import path for the existing data layer. The Supabase SDK is
// configured in `src/lib/backend/supabase/client.ts`; new UI/domain code should
// use app-facing modules and must not import this file directly (enforced by
// ESLint).
export { supabase, supabaseUrl } from './backend/supabase/client'
