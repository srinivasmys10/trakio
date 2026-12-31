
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
                    "activity_type": string,"created_at": string,"distance_m": number | null,"duration_s": number | null,"id": number,"notes": string | null,"ref": string,"run_date": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activity_type"?: string,"created_at"?: string,"distance_m"?: number | null,"duration_s"?: number | null,"id"?: never,"notes"?: string | null,"ref"?: string,"run_date": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "activity_type"?: string,"created_at"?: string,"distance_m"?: number | null,"duration_s"?: number | null,"id"?: never,"notes"?: string | null,"ref"?: string,"run_date"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"run_activities": {
                  Row: {
                    "activity_type": string,"avg_cadence_spm": number | null,"avg_heart_rate_bpm": number | null,"calories_kcal": number | null,"client_updated_at": string,"created_at": string,"distance_m": number,"elapsed_s": number,"elevation_gain_m": number | null,"elevation_loss_m": number | null,"engine_version": number,"gps_quality": Json | null,"has_route": boolean,"id": string,"local_date": string,"max_heart_rate_bpm": number | null,"moving_s": number,"moving_time_estimated": boolean,"notes": string | null,"recording_platform": string | null,"route_bounds": Json | null,"rpe": number | null,"source": string,"source_uid": string | null,"started_at": string,"timezone": string,"title": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activity_type"?: string,"avg_cadence_spm"?: number | null,"avg_heart_rate_bpm"?: number | null,"calories_kcal"?: number | null,"client_updated_at"?: string,"created_at"?: string,"distance_m": number,"elapsed_s": number,"elevation_gain_m"?: number | null,"elevation_loss_m"?: number | null,"engine_version"?: number,"gps_quality"?: Json | null,"has_route"?: boolean,"id": string,"local_date": string,"max_heart_rate_bpm"?: number | null,"moving_s": number,"moving_time_estimated"?: boolean,"notes"?: string | null,"recording_platform"?: string | null,"route_bounds"?: Json | null,"rpe"?: number | null,"source": string,"source_uid"?: string | null,"started_at": string,"timezone": string,"title"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "activity_type"?: string,"avg_cadence_spm"?: number | null,"avg_heart_rate_bpm"?: number | null,"calories_kcal"?: number | null,"client_updated_at"?: string,"created_at"?: string,"distance_m"?: number,"elapsed_s"?: number,"elevation_gain_m"?: number | null,"elevation_loss_m"?: number | null,"engine_version"?: number,"gps_quality"?: Json | null,"has_route"?: boolean,"id"?: string,"local_date"?: string,"max_heart_rate_bpm"?: number | null,"moving_s"?: number,"moving_time_estimated"?: boolean,"notes"?: string | null,"recording_platform"?: string | null,"route_bounds"?: Json | null,"rpe"?: number | null,"source"?: string,"source_uid"?: string | null,"started_at"?: string,"timezone"?: string,"title"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"run_activity_splits": {
                  Row: {
                    "activity_id": string,"avg_cadence_spm": number | null,"avg_heart_rate_bpm": number | null,"distance_m": number,"elapsed_ms": number,"elevation_delta_m": number | null,"end_ms": number,"is_partial": boolean,"moving_ms": number,"pace_s_per_km": number | null,"split_index": number,"start_ms": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activity_id": string,"avg_cadence_spm"?: number | null,"avg_heart_rate_bpm"?: number | null,"distance_m": number,"elapsed_ms": number,"elevation_delta_m"?: number | null,"end_ms": number,"is_partial"?: boolean,"moving_ms": number,"pace_s_per_km"?: number | null,"split_index": number,"start_ms": number,"user_id"?: string
                  }
                  Update: {
                    "activity_id"?: string,"avg_cadence_spm"?: number | null,"avg_heart_rate_bpm"?: number | null,"distance_m"?: number,"elapsed_ms"?: number,"elevation_delta_m"?: number | null,"end_ms"?: number,"is_partial"?: boolean,"moving_ms"?: number,"pace_s_per_km"?: number | null,"split_index"?: number,"start_ms"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "run_activity_splits_activity_id_fkey"
      columns: ["activity_id"]
isOneToOne: false
      referencedRelation: "run_activities"
      referencedColumns: ["id"]
    }
                  ]
                },"run_activity_streams": {
                  Row: {
                    "activity_id": string,"byte_size": number,"created_at": string,"data": string,"encoding": string,"sample_count": number,"sha256": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activity_id": string,"byte_size": number,"created_at"?: string,"data": string,"encoding": string,"sample_count": number,"sha256"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "activity_id"?: string,"byte_size"?: number,"created_at"?: string,"data"?: string,"encoding"?: string,"sample_count"?: number,"sha256"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "run_activity_streams_activity_id_fkey"
      columns: ["activity_id"]
isOneToOne: true
      referencedRelation: "run_activities"
      referencedColumns: ["id"]
    }
                  ]
                },"run_activity_tombstones": {
                  Row: {
                    "activity_id": string,"deleted_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activity_id": string,"deleted_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "activity_id"?: string,"deleted_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"feature_requests": {
                  Row: {
                    "body": string,"created_at": string,"created_by": string,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"created_by"?: string,"id"?: string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"created_by"?: string,"id"?: string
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
                    "aliases": (string)[] | null,"archived_at": string | null,"client_mutation_id"?: string | null,"created_at": string,"created_by": string | null,"default_reps": string,"default_sets": number,"description": string,"difficulty": string | null,"equipment": (string)[] | null,"exercise_type": string,"id": number,"impact_areas": (string)[],"instructions": (string)[] | null,"is_starter": boolean,"name": string,"primary_muscles": (string)[] | null,"secondary_muscles": (string)[] | null,"slug": string | null,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "aliases"?: (string)[] | null,"archived_at"?: string | null,"client_mutation_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"default_reps"?: string,"default_sets"?: number,"description"?: string,"difficulty"?: string | null,"equipment"?: (string)[] | null,"exercise_type"?: string,"id"?: number,"impact_areas"?: (string)[],"instructions"?: (string)[] | null,"is_starter"?: boolean,"name": string,"primary_muscles"?: (string)[] | null,"secondary_muscles"?: (string)[] | null,"slug"?: string | null,"sort_order"?: number
                  }
                  Update: {
                    "aliases"?: (string)[] | null,"archived_at"?: string | null,"client_mutation_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"default_reps"?: string,"default_sets"?: number,"description"?: string,"difficulty"?: string | null,"equipment"?: (string)[] | null,"exercise_type"?: string,"id"?: number,"impact_areas"?: (string)[],"instructions"?: (string)[] | null,"is_starter"?: boolean,"name"?: string,"primary_muscles"?: (string)[] | null,"secondary_muscles"?: (string)[] | null,"slug"?: string | null,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"body_measurements": {
                  Row: {
                    "client_mutation_id": string | null,"created_at": string,"id": string,"measured_on": string,"metric": string,"note": string | null,"secondary_value": number | null,"side": string | null,"unit": string,"user_id": string,"value": number
                  }
                  ComputedFields: never
                  Insert: {
                    "client_mutation_id"?: string | null,"created_at"?: string,"id"?: string,"measured_on": string,"metric": string,"note"?: string | null,"secondary_value"?: number | null,"side"?: string | null,"unit": string,"user_id"?: string,"value": number
                  }
                  Update: {
                    "client_mutation_id"?: string | null,"created_at"?: string,"id"?: string,"measured_on"?: string,"metric"?: string,"note"?: string | null,"secondary_value"?: number | null,"side"?: string | null,"unit"?: string,"user_id"?: string,"value"?: number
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
                },"strength_sessions": {
                  Row: {
                    "client_mutation_id": string,"client_updated_at": string,"created_at": string,"duration_s": number,"ended_at": string,"id": string,"is_deload": boolean,"local_date": string,"name": string,"notes": string | null,"source": string,"source_uid": string | null,"started_at": string,"timezone": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "client_mutation_id": string,"client_updated_at": string,"created_at"?: string,"duration_s": number,"ended_at": string,"id": string,"is_deload"?: boolean,"local_date": string,"name"?: string,"notes"?: string | null,"source"?: string,"source_uid"?: string | null,"started_at": string,"timezone": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "client_mutation_id"?: string,"client_updated_at"?: string,"created_at"?: string,"duration_s"?: number,"ended_at"?: string,"id"?: string,"is_deload"?: boolean,"local_date"?: string,"name"?: string,"notes"?: string | null,"source"?: string,"source_uid"?: string | null,"started_at"?: string,"timezone"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [

                  ]
                },"strength_session_exercises": {
                  Row: {
                    "created_at": string,"exercise_id": number,"exercise_name": string,"id": string,"notes": string | null,"position": number,"rest_s": number | null,"session_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"exercise_id": number,"exercise_name": string,"id": string,"notes"?: string | null,"position": number,"rest_s"?: number | null,"session_id": string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"exercise_id"?: number,"exercise_name"?: string,"id"?: string,"notes"?: string | null,"position"?: number,"rest_s"?: number | null,"session_id"?: string,"user_id"?: string
                  }
                  Relationships: [

                  ]
                },"strength_sets": {
                  Row: {
                    "created_at": string,"distance_m": number | null,"duration_s": number | null,"id": string,"note": string | null,"position": number,"reps": number | null,"reps_left": number | null,"reps_right": number | null,"rir": number | null,"rpe": number | null,"session_exercise_id": string,"set_kind": string,"user_id": string,"weight_kg": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"distance_m"?: number | null,"duration_s"?: number | null,"id": string,"note"?: string | null,"position": number,"reps"?: number | null,"reps_left"?: number | null,"reps_right"?: number | null,"rir"?: number | null,"rpe"?: number | null,"session_exercise_id": string,"set_kind"?: string,"user_id"?: string,"weight_kg"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"distance_m"?: number | null,"duration_s"?: number | null,"id"?: string,"note"?: string | null,"position"?: number,"reps"?: number | null,"reps_left"?: number | null,"reps_right"?: number | null,"rir"?: number | null,"rpe"?: number | null,"session_exercise_id"?: string,"set_kind"?: string,"user_id"?: string,"weight_kg"?: number | null
                  }
                  Relationships: [

                  ]
                },"strength_session_tombstones": {
                  Row: {
                    "deleted_at": string,"session_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "deleted_at"?: string,"session_id": string,"user_id"?: string
                  }
                  Update: {
                    "deleted_at"?: string,"session_id"?: string,"user_id"?: string
                  }
                  Relationships: [

                  ]
                },"strength_progression_rules": {
                  Row: {
                    "config": Json,"created_at": string,"exercise_id": number,"id": string,"kind": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "config"?: Json,"created_at"?: string,"exercise_id": number,"id"?: string,"kind": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "config"?: Json,"created_at"?: string,"exercise_id"?: number,"id"?: string,"kind"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [

                  ]
                },"gym_places": {
                  Row: {
                    "bar_kg": number | null,"created_at": string,"dumbbells_kg": number[],"equipment": string[],"id": string,"name": string,"plates": Json,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bar_kg"?: number | null,"created_at"?: string,"dumbbells_kg"?: number[],"equipment"?: string[],"id"?: string,"name": string,"plates"?: Json,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "bar_kg"?: number | null,"created_at"?: string,"dumbbells_kg"?: number[],"equipment"?: string[],"id"?: string,"name"?: string,"plates"?: Json,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [

                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "delete_strength_session":
{ Args: { "p_session_id": string }; Returns: Json
                           }
            "save_strength_session":
{ Args: { "p_session": Json }; Returns: Json
                           }
            "delete_run_activity":
{ Args: { "p_id": string }; Returns: undefined
                           }
            "save_run_activity":
{ Args: { "p_activity": Json; "p_splits"?: Json; "p_stream"?: Json; "p_restore"?: boolean }; Returns: Json
                           }
            "update_run_activity_details":
{ Args: { "p_id": string; "p_title": string; "p_notes": string; "p_rpe": number; "p_client_updated_at": string }; Returns: Json
                           }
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
