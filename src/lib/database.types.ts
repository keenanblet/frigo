// Types de la base, écrits à la main au format `supabase gen types typescript`
// d'après supabase/migrations/20261212000000_init.sql (source de vérité).
// À remplacer par la sortie de `npm run db:types` dès qu'un projet est lié.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Permet à supabase-js d'inférer les fonctionnalités PostgREST disponibles.
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      conservation_rules: {
        Row: {
          category_id: string | null
          created_at: string
          household_id: string | null
          id: string
          label: string
          meal_type: Database["public"]["Enums"]["prepared_meal_type"] | null
          notes: string | null
          shelf_life_days: number
          source: string | null
          storage: Database["public"]["Enums"]["storage_location"]
          updated_at: string
        }
        Insert: {
          category_id?: string | null
          created_at?: string
          household_id?: string | null
          id?: string
          label: string
          meal_type?: Database["public"]["Enums"]["prepared_meal_type"] | null
          notes?: string | null
          shelf_life_days: number
          source?: string | null
          storage?: Database["public"]["Enums"]["storage_location"]
          updated_at?: string
        }
        Update: {
          category_id?: string | null
          created_at?: string
          household_id?: string | null
          id?: string
          label?: string
          meal_type?: Database["public"]["Enums"]["prepared_meal_type"] | null
          notes?: string | null
          shelf_life_days?: number
          source?: string | null
          storage?: Database["public"]["Enums"]["storage_location"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "conservation_rules_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "food_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conservation_rules_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      food_categories: {
        Row: {
          created_at: string
          household_id: string | null
          icon: string
          id: string
          name: string
          slug: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          household_id?: string | null
          icon?: string
          id?: string
          name: string
          slug: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          household_id?: string | null
          icon?: string
          id?: string
          name?: string
          slug?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "food_categories_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      food_consumptions: {
        Row: {
          action: Database["public"]["Enums"]["consumption_action"]
          category_id: string | null
          food_id: string | null
          food_kind: Database["public"]["Enums"]["food_kind"]
          food_name: string
          household_id: string
          id: string
          occurred_at: string
          prepared_meal_id: string | null
          quantity: number | null
          unit: string | null
          user_id: string | null
        }
        Insert: {
          action: Database["public"]["Enums"]["consumption_action"]
          category_id?: string | null
          food_id?: string | null
          food_kind?: Database["public"]["Enums"]["food_kind"]
          food_name: string
          household_id: string
          id?: string
          occurred_at?: string
          prepared_meal_id?: string | null
          quantity?: number | null
          unit?: string | null
          user_id?: string | null
        }
        Update: {
          action?: Database["public"]["Enums"]["consumption_action"]
          category_id?: string | null
          food_id?: string | null
          food_kind?: Database["public"]["Enums"]["food_kind"]
          food_name?: string
          household_id?: string
          id?: string
          occurred_at?: string
          prepared_meal_id?: string | null
          quantity?: number | null
          unit?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "food_consumptions_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "food_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "food_consumptions_food_fk"
            columns: ["household_id", "food_id"]
            isOneToOne: false
            referencedRelation: "foods"
            referencedColumns: ["household_id", "id"]
          },
          {
            foreignKeyName: "food_consumptions_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "food_consumptions_meal_fk"
            columns: ["household_id", "prepared_meal_id"]
            isOneToOne: false
            referencedRelation: "prepared_meals"
            referencedColumns: ["household_id", "id"]
          },
          {
            foreignKeyName: "food_consumptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      foods: {
        Row: {
          added_by: string | null
          category_id: string | null
          closed_at: string | null
          created_at: string
          expiry_date: string
          expiry_source: Database["public"]["Enums"]["expiry_source"]
          household_id: string
          id: string
          kind: Database["public"]["Enums"]["food_kind"]
          name: string
          notes: string | null
          quantity: number | null
          status: Database["public"]["Enums"]["food_status"]
          storage: Database["public"]["Enums"]["storage_location"]
          unit: string | null
          updated_at: string
        }
        Insert: {
          added_by?: string | null
          category_id?: string | null
          closed_at?: string | null
          created_at?: string
          expiry_date: string
          expiry_source?: Database["public"]["Enums"]["expiry_source"]
          household_id: string
          id?: string
          kind?: Database["public"]["Enums"]["food_kind"]
          name: string
          notes?: string | null
          quantity?: number | null
          status?: Database["public"]["Enums"]["food_status"]
          storage?: Database["public"]["Enums"]["storage_location"]
          unit?: string | null
          updated_at?: string
        }
        Update: {
          added_by?: string | null
          category_id?: string | null
          closed_at?: string | null
          created_at?: string
          expiry_date?: string
          expiry_source?: Database["public"]["Enums"]["expiry_source"]
          household_id?: string
          id?: string
          kind?: Database["public"]["Enums"]["food_kind"]
          name?: string
          notes?: string | null
          quantity?: number | null
          status?: Database["public"]["Enums"]["food_status"]
          storage?: Database["public"]["Enums"]["storage_location"]
          unit?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "foods_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "foods_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "food_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "foods_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      household_invitations: {
        Row: {
          code: string
          created_at: string
          created_by: string
          expires_at: string
          household_id: string
          id: string
          max_uses: number | null
          revoked_at: string | null
          use_count: number
        }
        Insert: {
          code?: string
          created_at?: string
          created_by?: string
          expires_at?: string
          household_id: string
          id?: string
          max_uses?: number | null
          revoked_at?: string | null
          use_count?: number
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string
          expires_at?: string
          household_id?: string
          id?: string
          max_uses?: number | null
          revoked_at?: string | null
          use_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "household_invitations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "household_invitations_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      household_members: {
        Row: {
          household_id: string
          joined_at: string
          role: Database["public"]["Enums"]["household_role"]
          user_id: string
        }
        Insert: {
          household_id: string
          joined_at?: string
          role?: Database["public"]["Enums"]["household_role"]
          user_id: string
        }
        Update: {
          household_id?: string
          joined_at?: string
          role?: Database["public"]["Enums"]["household_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "household_members_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "household_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      household_settings: {
        Row: {
          default_notify_offsets: number[]
          default_notify_time: string
          household_id: string
          soon_threshold_days: number
          updated_at: string
        }
        Insert: {
          default_notify_offsets?: number[]
          default_notify_time?: string
          household_id: string
          soon_threshold_days?: number
          updated_at?: string
        }
        Update: {
          default_notify_offsets?: number[]
          default_notify_time?: string
          household_id?: string
          soon_threshold_days?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "household_settings_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: true
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      households: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
          timezone: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          timezone?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          timezone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "households_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_digests: {
        Row: {
          attempts: number
          claimed_at: string
          created_at: string
          error: string | null
          household_id: string
          id: string
          local_date: string
          retryable: boolean
          sent_at: string | null
          status: string
          user_id: string
        }
        Insert: {
          attempts?: number
          claimed_at?: string
          created_at?: string
          error?: string | null
          household_id: string
          id?: string
          local_date: string
          retryable?: boolean
          sent_at?: string | null
          status?: string
          user_id: string
        }
        Update: {
          attempts?: number
          claimed_at?: string
          created_at?: string
          error?: string | null
          household_id?: string
          id?: string
          local_date?: string
          retryable?: boolean
          sent_at?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_digests_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_digests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_logs: {
        Row: {
          created_at: string
          digest_id: string | null
          error: string | null
          expiry_date: string
          food_id: string
          household_id: string
          id: string
          offset_days: number
          sent_at: string | null
          status: Database["public"]["Enums"]["notification_status"]
          user_id: string
        }
        Insert: {
          created_at?: string
          digest_id?: string | null
          error?: string | null
          expiry_date: string
          food_id: string
          household_id: string
          id?: string
          offset_days: number
          sent_at?: string | null
          status?: Database["public"]["Enums"]["notification_status"]
          user_id: string
        }
        Update: {
          created_at?: string
          digest_id?: string | null
          error?: string | null
          expiry_date?: string
          food_id?: string
          household_id?: string
          id?: string
          offset_days?: number
          sent_at?: string | null
          status?: Database["public"]["Enums"]["notification_status"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_logs_digest_id_fkey"
            columns: ["digest_id"]
            isOneToOne: false
            referencedRelation: "notification_digests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_logs_food_fk"
            columns: ["household_id", "food_id"]
            isOneToOne: false
            referencedRelation: "foods"
            referencedColumns: ["household_id", "id"]
          },
          {
            foreignKeyName: "notification_logs_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          enabled: boolean
          household_id: string
          notify_time: string
          offsets: number[]
          updated_at: string
          user_id: string
        }
        Insert: {
          enabled?: boolean
          household_id: string
          notify_time?: string
          offsets?: number[]
          updated_at?: string
          user_id: string
        }
        Update: {
          enabled?: boolean
          household_id?: string
          notify_time?: string
          offsets?: number[]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_household_id_user_id_fkey"
            columns: ["household_id", "user_id"]
            isOneToOne: true
            referencedRelation: "household_members"
            referencedColumns: ["household_id", "user_id"]
          },
        ]
      }
      notification_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          failure_count: number
          id: string
          last_seen_at: string
          p256dh: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          failure_count?: number
          id?: string
          last_seen_at?: string
          p256dh: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          failure_count?: number
          id?: string
          last_seen_at?: string
          p256dh?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      prepared_meal_ingredients: {
        Row: {
          category_id: string | null
          created_at: string
          food_id: string | null
          food_name: string
          household_id: string
          id: string
          ingredient_expiry_date: string | null
          ingredient_expiry_source: Database["public"]["Enums"]["expiry_source"] | null
          prepared_meal_id: string
          quantity_used: number | null
          unit: string | null
        }
        Insert: {
          category_id?: string | null
          created_at?: string
          food_id?: string | null
          food_name: string
          household_id: string
          id?: string
          ingredient_expiry_date?: string | null
          ingredient_expiry_source?: Database["public"]["Enums"]["expiry_source"] | null
          prepared_meal_id: string
          quantity_used?: number | null
          unit?: string | null
        }
        Update: {
          category_id?: string | null
          created_at?: string
          food_id?: string | null
          food_name?: string
          household_id?: string
          id?: string
          ingredient_expiry_date?: string | null
          ingredient_expiry_source?: Database["public"]["Enums"]["expiry_source"] | null
          prepared_meal_id?: string
          quantity_used?: number | null
          unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "prepared_meal_ingredients_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "food_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prepared_meal_ingredients_food_fk"
            columns: ["household_id", "food_id"]
            isOneToOne: false
            referencedRelation: "foods"
            referencedColumns: ["household_id", "id"]
          },
          {
            foreignKeyName: "prepared_meal_ingredients_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prepared_meal_ingredients_meal_fk"
            columns: ["household_id", "prepared_meal_id"]
            isOneToOne: false
            referencedRelation: "prepared_meals"
            referencedColumns: ["household_id", "id"]
          },
        ]
      }
      prepared_meals: {
        Row: {
          computed_expiry_date: string | null
          created_at: string
          created_by: string | null
          food_id: string
          household_id: string
          id: string
          meal_type: Database["public"]["Enums"]["prepared_meal_type"]
          prepared_at: string
          rule_id: string | null
          rule_shelf_life_days: number | null
          storage: Database["public"]["Enums"]["storage_location"]
          updated_at: string
        }
        Insert: {
          computed_expiry_date?: string | null
          created_at?: string
          created_by?: string | null
          food_id: string
          household_id: string
          id?: string
          meal_type: Database["public"]["Enums"]["prepared_meal_type"]
          prepared_at: string
          rule_id?: string | null
          rule_shelf_life_days?: number | null
          storage?: Database["public"]["Enums"]["storage_location"]
          updated_at?: string
        }
        Update: {
          computed_expiry_date?: string | null
          created_at?: string
          created_by?: string | null
          food_id?: string
          household_id?: string
          id?: string
          meal_type?: Database["public"]["Enums"]["prepared_meal_type"]
          prepared_at?: string
          rule_id?: string | null
          rule_shelf_life_days?: number | null
          storage?: Database["public"]["Enums"]["storage_location"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "prepared_meals_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prepared_meals_food_fk"
            columns: ["household_id", "food_id"]
            isOneToOne: false
            referencedRelation: "foods"
            referencedColumns: ["household_id", "id"]
          },
          {
            foreignKeyName: "prepared_meals_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prepared_meals_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "conservation_rules"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string
          id: string
          timezone: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string
          id: string
          timezone?: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string
          id?: string
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      user_state: {
        Row: {
          last_household_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          last_household_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          last_household_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_state_membership_fk"
            columns: ["last_household_id", "user_id"]
            isOneToOne: false
            referencedRelation: "household_members"
            referencedColumns: ["household_id", "user_id"]
          },
          {
            foreignKeyName: "user_state_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      foods_with_urgency: {
        Row: {
          added_by: string | null
          category_id: string | null
          created_at: string | null
          days_left: number | null
          expiry_date: string | null
          expiry_source: Database["public"]["Enums"]["expiry_source"] | null
          household_id: string | null
          id: string | null
          kind: Database["public"]["Enums"]["food_kind"] | null
          name: string | null
          notes: string | null
          quantity: number | null
          status: Database["public"]["Enums"]["food_status"] | null
          storage: Database["public"]["Enums"]["storage_location"] | null
          unit: string | null
          updated_at: string | null
          /** 'expired' | 'today' | 'soon' | 'ok' (texte calculé par la vue) */
          urgency: string | null
        }
        Relationships: [
          {
            foreignKeyName: "foods_added_by_fkey"
            columns: ["added_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "foods_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "food_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "foods_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      claim_due_notifications: {
        Args: { p_limit?: number; p_now?: string }
        Returns: {
          attempt: number
          digest_id: string
          /** [{ name: string, expiry_date: string, offset_days: number }] */
          foods: Json
          household_count: number
          household_id: string
          household_name: string
          local_date: string
          user_id: string
        }[]
      }
      consume_food: {
        Args: {
          p_action?: Database["public"]["Enums"]["consumption_action"]
          p_food_id: string
          p_quantity?: number
        }
        Returns: Database["public"]["Tables"]["food_consumptions"]["Row"]
      }
      create_household: {
        Args: { p_name: string; p_timezone?: string }
        Returns: Database["public"]["Tables"]["households"]["Row"]
      }
      create_prepared_meal: {
        Args: {
          p_category_id?: string
          p_expiry_date?: string
          p_household_id: string
          /** Tableau JSON : [{ food_id: uuid, quantity?: number }] */
          p_ingredients: Json
          p_meal_id?: string
          p_meal_type: Database["public"]["Enums"]["prepared_meal_type"]
          p_name: string
          p_notes?: string
          p_prepared_at?: string
          p_quantity?: number
          p_storage?: Database["public"]["Enums"]["storage_location"]
          p_unit?: string
        }
        Returns: Database["public"]["Tables"]["prepared_meals"]["Row"]
      }
      finish_notification_digests: { Args: { p_results: Json }; Returns: number }
      generate_invite_code: { Args: never; Returns: string }
      is_household_member: {
        Args: { p_household_id: string }
        Returns: boolean
      }
      is_household_owner: {
        Args: { p_household_id: string }
        Returns: boolean
      }
      is_valid_timezone: { Args: { p_tz: string }; Returns: boolean }
      join_household_by_code: { Args: { p_code: string }; Returns: string }
      preview_invitation: {
        Args: { p_code: string }
        Returns: {
          expires_at: string
          household_name: string
          member_count: number
        }[]
      }
      register_push_subscription: {
        Args: {
          p_auth: string
          p_endpoint: string
          p_p256dh: string
          p_user_agent?: string
        }
        Returns: string
      }
      restore_food: {
        Args: { p_consumption_id?: string; p_food_id: string }
        Returns: Database["public"]["Tables"]["foods"]["Row"]
      }
      shares_household_with: { Args: { p_user_id: string }; Returns: boolean }
      suggest_expiry_date: {
        Args: {
          p_category_id: string
          p_from?: string
          p_household_id: string
          p_storage?: Database["public"]["Enums"]["storage_location"]
        }
        Returns: string
      }
    }
    Enums: {
      consumption_action: "consumed" | "discarded" | "used_in_meal"
      expiry_source: "package_dlc" | "package_ddm" | "estimated_rule" | "manual"
      food_kind: "item" | "prepared_meal"
      food_status: "active" | "consumed" | "discarded" | "used_in_meal"
      household_role: "owner" | "member"
      notification_status: "pending" | "sent" | "failed"
      prepared_meal_type:
        | "cooked_meat"
        | "cooked_poultry"
        | "cooked_fish"
        | "seafood"
        | "cooked_vegetables"
        | "soup"
        | "cooked_rice"
        | "cooked_pasta"
        | "egg_dish"
        | "dairy_dessert"
        | "sauce"
        | "mixed_dish"
        | "other"
      storage_location: "fridge" | "freezer" | "pantry"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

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
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      consumption_action: ["consumed", "discarded", "used_in_meal"],
      expiry_source: ["package_dlc", "package_ddm", "estimated_rule", "manual"],
      food_kind: ["item", "prepared_meal"],
      food_status: ["active", "consumed", "discarded", "used_in_meal"],
      household_role: ["owner", "member"],
      notification_status: ["pending", "sent", "failed"],
      prepared_meal_type: [
        "cooked_meat",
        "cooked_poultry",
        "cooked_fish",
        "seafood",
        "cooked_vegetables",
        "soup",
        "cooked_rice",
        "cooked_pasta",
        "egg_dish",
        "dairy_dessert",
        "sauce",
        "mixed_dish",
        "other",
      ],
      storage_location: ["fridge", "freezer", "pantry"],
    },
  },
} as const
