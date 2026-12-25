
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "arcade_xp_events": {
                  Row: {
                    "created_at": string,"earned_on": string,"kind": string,"ref_key": string,"user_id": string,"xp": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"earned_on": string,"kind": string,"ref_key": string,"user_id"?: string,"xp": number
                  }
                  Update: {
                    "created_at"?: string,"earned_on"?: string,"kind"?: string,"ref_key"?: string,"user_id"?: string,"xp"?: number
                  }
                  Relationships: [
                    
                  ]
                },"free_runs": {
                  Row: {
                    "created_at": string,"distance_m": number | null,"duration_s": number | null,"id": number,"notes": string | null,"ref": string,"run_date": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"distance_m"?: number | null,"duration_s"?: number | null,"id"?: never,"notes"?: string | null,"ref"?: string,"run_date": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"distance_m"?: number | null,"duration_s"?: number | null,"id"?: never,"notes"?: string | null,"ref"?: string,"run_date"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"hidden_exercises": {
                  Row: {
                    "created_at": string,"exercise_id": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"exercise_id": number,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"exercise_id"?: number,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"exercise_favourites": {
                  Row: {
                    "created_at": string,"exercise_id": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"exercise_id": number,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"exercise_id"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "exercise_favourites_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercise_library"
      referencedColumns: ["id"]
    }
                  ]
                },"exercise_library": {
                  Row: {
                    "archived_at": string | null,"audio_url": string | null,"client_mutation_id"?: string | null,"created_at": string,"created_by": string | null,"default_reps": string,"default_sets": number,"description": string,"exercise_type": string,"id": number,"impact_areas": (string)[],"name": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"audio_url"?: string | null,"client_mutation_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"default_reps"?: string,"default_sets"?: number,"description"?: string,"exercise_type"?: string,"id"?: number,"impact_areas"?: (string)[],"name": string,"sort_order"?: number
                  }
                  Update: {
                    "archived_at"?: string | null,"audio_url"?: string | null,"client_mutation_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"default_reps"?: string,"default_sets"?: number,"description"?: string,"exercise_type"?: string,"id"?: number,"impact_areas"?: (string)[],"name"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"marathon_completions": {
                  Row: {
                    "created_at": string,"date": string,"plan_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"date": string,"plan_id": string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"date"?: string,"plan_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"marathon_run_logs": {
                  Row: {
                    "created_at": string,"date": string,"distance_m": number | null,"duration_s": number | null,"notes": string | null,"plan_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"date": string,"distance_m"?: number | null,"duration_s"?: number | null,"notes"?: string | null,"plan_id": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"date"?: string,"distance_m"?: number | null,"duration_s"?: number | null,"notes"?: string | null,"plan_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"running_enrollments": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"id": number,"plan_id": string,"progress_key": string,"start_date": string,"status": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: never,"plan_id": string,"progress_key": string,"start_date": string,"status"?: string,"user_id"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: never,"plan_id"?: string,"progress_key"?: string,"start_date"?: string,"status"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"saved_week_splits": {
                  Row: {
                    "created_at": string,"days": Json,"id": string,"name": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"days": Json,"id"?: string,"name": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"days"?: Json,"id"?: string,"name"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"user_mode_state": {
                  Row: {
                    "mode_id": string,"payload": Json,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "mode_id": string,"payload"?: Json,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "mode_id"?: string,"payload"?: Json,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"user_profiles": {
                  Row: {
                    "created_at": string,"id": string,"preferred_mode": string | null,"username": string | null,"week_split": Json | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id": string,"preferred_mode"?: string | null,"username"?: string | null,"week_split"?: Json | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"preferred_mode"?: string | null,"username"?: string | null,"week_split"?: Json | null
                  }
                  Relationships: [
                    
                  ]
                },"workout_day_completions": {
                  Row: {
                    "completed_at": string | null,"id": number,"user_id": string,"week_start": string,"weekday": Database["public"]['Enums']["weekday"]
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"id"?: number,"user_id"?: string,"week_start": string,"weekday": Database["public"]['Enums']["weekday"]
                  }
                  Update: {
                    "completed_at"?: string | null,"id"?: number,"user_id"?: string,"week_start"?: string,"weekday"?: Database["public"]['Enums']["weekday"]
                  }
                  Relationships: [
                    
                  ]
                },"workout_plans": {
                  Row: {
                    "client_mutation_id"?: string | null,"completed_at": string | null,"created_at": string,"custom_reps": string | null,"custom_sets": number | null,"exercise_id": number,"id": number,"notes": string,"sort_order": number,"user_id": string,"week_start": string,"weekday": Database["public"]['Enums']["weekday"]
                  }
                  ComputedFields: never
                  Insert: {
                    "client_mutation_id"?: string | null,"completed_at"?: string | null,"created_at"?: string,"custom_reps"?: string | null,"custom_sets"?: number | null,"exercise_id": number,"id"?: number,"notes"?: string,"sort_order"?: number,"user_id"?: string,"week_start": string,"weekday": Database["public"]['Enums']["weekday"]
                  }
                  Update: {
                    "client_mutation_id"?: string | null,"completed_at"?: string | null,"created_at"?: string,"custom_reps"?: string | null,"custom_sets"?: number | null,"exercise_id"?: number,"id"?: number,"notes"?: string,"sort_order"?: number,"user_id"?: string,"week_start"?: string,"weekday"?: Database["public"]['Enums']["weekday"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "workout_plans_exercise_id_fkey"
      columns: ["exercise_id"]
isOneToOne: false
      referencedRelation: "exercise_library"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "get_exercise_last_performed":
{ Args: Record<PropertyKey, never>; Returns: {
              "exercise_id": number,"last_performed": string
            }[]
                           }
          }
          Enums: {
            "weekday": "Monday"|"Tuesday"|"Wednesday"|"Thursday"|"Friday"|"Saturday"|"Sunday"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "weekday": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
          }
        }
} as const
