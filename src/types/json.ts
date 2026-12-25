// App-owned JSON value type, independent of the generated Supabase types.
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]
