export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      bills: {
        Row: {
          bill_date: string
          bill_number: string
          created_at: string
          customer_address: string | null
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          discount: number
          grand_total: number
          id: string
          line_items: Json
          notes: string | null
          status: string
          subtotal: number
          tax: number
          transport_charges: number
          updated_at: string
        }
        Insert: {
          bill_date?: string
          // Optional since 20260908010000: the bills_assign_bill_number trigger
          // fills it from the series when omitted.
          bill_number?: string
          created_at?: string
          customer_address?: string | null
          customer_id?: string | null
          customer_name: string
          customer_phone?: string | null
          discount?: number
          grand_total?: number
          id?: string
          line_items?: Json
          notes?: string | null
          status?: string
          subtotal?: number
          tax?: number
          transport_charges?: number
          updated_at?: string
        }
        Update: {
          bill_date?: string
          bill_number?: string
          created_at?: string
          customer_address?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          discount?: number
          grand_total?: number
          id?: string
          line_items?: Json
          notes?: string | null
          status?: string
          subtotal?: number
          tax?: number
          transport_charges?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bills_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_ledger_balance"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "bills_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      company_settings: {
        Row: {
          address: string
          bill_prefix: string
          bill_start_date: string
          business_name: string
          gst_number: string
          id: string
          last_backup_at: string | null
          last_backup_by: string | null
          next_bill_number: number
          phone: string | null
          updated_at: string
        }
        Insert: {
          address?: string
          bill_prefix?: string
          bill_start_date?: string
          business_name?: string
          gst_number?: string
          id?: string
          last_backup_at?: string | null
          last_backup_by?: string | null
          next_bill_number?: number
          phone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string
          bill_prefix?: string
          bill_start_date?: string
          business_name?: string
          gst_number?: string
          id?: string
          last_backup_at?: string | null
          last_backup_by?: string | null
          next_bill_number?: number
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      customers: {
        Row: {
          address: string | null
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
          phone: string | null
          updated_at: string
        }
        Insert: {
          address?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      expense_categories: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          in_production_cost: boolean
          is_active: boolean
          is_salary: boolean
          name: string
          period_type: string
          tracks_units: boolean
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          in_production_cost?: boolean
          is_active?: boolean
          is_salary?: boolean
          name: string
          period_type?: string
          tracks_units?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          in_production_cost?: boolean
          is_active?: boolean
          is_salary?: boolean
          name?: string
          period_type?: string
          tracks_units?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      expenses: {
        Row: {
          amount: number
          category_id: string
          created_at: string
          created_by: string | null
          entry_date: string
          id: string
          notes: string | null
          period_end: string
          period_start: string
          salary_payment_id: string | null
          units: number | null
          updated_at: string
        }
        Insert: {
          amount: number
          category_id: string
          created_at?: string
          created_by?: string | null
          entry_date?: string
          id?: string
          notes?: string | null
          period_end: string
          period_start: string
          salary_payment_id?: string | null
          units?: number | null
          updated_at?: string
        }
        Update: {
          amount?: number
          category_id?: string
          created_at?: string
          created_by?: string | null
          entry_date?: string
          id?: string
          notes?: string | null
          period_end?: string
          period_start?: string
          salary_payment_id?: string | null
          units?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "expenses_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "expense_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      factory_waste_entries: {
        Row: {
          created_at: string
          created_by: string | null
          entry_date: string
          id: string
          notes: string | null
          quantity_kg: number
          scrap_type_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          entry_date?: string
          id?: string
          notes?: string | null
          quantity_kg: number
          scrap_type_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          entry_date?: string
          id?: string
          notes?: string | null
          quantity_kg?: number
          scrap_type_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "factory_waste_entries_scrap_type_id_fkey"
            columns: ["scrap_type_id"]
            isOneToOne: false
            referencedRelation: "scrap_stock"
            referencedColumns: ["scrap_type_id"]
          },
          {
            foreignKeyName: "factory_waste_entries_scrap_type_id_fkey"
            columns: ["scrap_type_id"]
            isOneToOne: false
            referencedRelation: "scrap_types"
            referencedColumns: ["id"]
          },
        ]
      }
      ledger_transactions: {
        Row: {
          amount: number
          bill_id: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          date: string
          id: string
          note: string | null
          payment_app: string | null
          payment_mode: string | null
          type: string
          updated_at: string
        }
        Insert: {
          amount: number
          bill_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          date?: string
          id?: string
          note?: string | null
          payment_app?: string | null
          payment_mode?: string | null
          type: string
          updated_at?: string
        }
        Update: {
          amount?: number
          bill_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          date?: string
          id?: string
          note?: string | null
          payment_app?: string | null
          payment_mode?: string | null
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ledger_transactions_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "bill_payment_status"
            referencedColumns: ["bill_id"]
          },
          {
            foreignKeyName: "ledger_transactions_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_transactions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_ledger_balance"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "ledger_transactions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      low_stock_thresholds: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          item_id: string
          item_type: string
          min_quantity: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          item_id: string
          item_type: string
          min_quantity: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          item_id?: string
          item_type?: string
          min_quantity?: number
          updated_at?: string
        }
        Relationships: []
      }
      opening_balances: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          item_id: string
          item_type: string
          quantity: number
          unit: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          item_id: string
          item_type: string
          quantity: number
          unit: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          item_id?: string
          item_type?: string
          quantity?: number
          unit?: string
          updated_at?: string
        }
        Relationships: []
      }
      pipe_products: {
        Row: {
          created_at: string
          created_by: string | null
          diameter_inches: number
          id: string
          is_active: boolean
          updated_at: string
          weight_kg: number
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          diameter_inches: number
          id?: string
          is_active?: boolean
          updated_at?: string
          weight_kg: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          diameter_inches?: number
          id?: string
          is_active?: boolean
          updated_at?: string
          weight_kg?: number
        }
        Relationships: []
      }
      production_entries: {
        Row: {
          started_at: string | null
          ended_at: string | null
          created_at: string
          created_by: string | null
          entry_date: string
          id: string
          notes: string | null
          pipe_product_id: string
          quantity: number
          updated_at: string
        }
        Insert: {
          started_at?: string | null
          ended_at?: string | null
          created_at?: string
          created_by?: string | null
          entry_date?: string
          id?: string
          notes?: string | null
          pipe_product_id: string
          quantity: number
          updated_at?: string
        }
        Update: {
          started_at?: string | null
          ended_at?: string | null
          created_at?: string
          created_by?: string | null
          entry_date?: string
          id?: string
          notes?: string | null
          pipe_product_id?: string
          quantity?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_entries_pipe_product_id_fkey"
            columns: ["pipe_product_id"]
            isOneToOne: false
            referencedRelation: "finished_goods_stock"
            referencedColumns: ["pipe_product_id"]
          },
          {
            foreignKeyName: "production_entries_pipe_product_id_fkey"
            columns: ["pipe_product_id"]
            isOneToOne: false
            referencedRelation: "pipe_products"
            referencedColumns: ["id"]
          },
        ]
      }
      raw_material_purchase_returns: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          purchase_id: string
          quantity_kg: number
          reason: string
          return_date: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          purchase_id: string
          quantity_kg: number
          reason: string
          return_date?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          purchase_id?: string
          quantity_kg?: number
          reason?: string
          return_date?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "raw_material_purchase_returns_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "raw_material_purchases"
            referencedColumns: ["id"]
          },
        ]
      }
      raw_material_purchases: {
        Row: {
          cost: number | null
          created_at: string
          created_by: string | null
          entry_date: string
          extra_charges: number
          entry_mode: string
          id: string
          notes: string | null
          num_bags: number | null
          pack_kg: number | null
          price_per_kg: number | null
          raw_material_type_id: string
          supplier_id: string | null
          supplier_name: string | null
          total_qty_kg: number
          transport_charges: number
          updated_at: string
        }
        Insert: {
          cost?: number | null
          created_at?: string
          created_by?: string | null
          entry_date?: string
          extra_charges?: number
          entry_mode: string
          id?: string
          notes?: string | null
          num_bags?: number | null
          pack_kg?: number | null
          price_per_kg?: number | null
          raw_material_type_id: string
          supplier_id?: string | null
          supplier_name?: string | null
          total_qty_kg: number
          transport_charges?: number
          updated_at?: string
        }
        Update: {
          cost?: number | null
          created_at?: string
          created_by?: string | null
          entry_date?: string
          extra_charges?: number
          entry_mode?: string
          id?: string
          notes?: string | null
          num_bags?: number | null
          pack_kg?: number | null
          price_per_kg?: number | null
          raw_material_type_id?: string
          supplier_id?: string | null
          supplier_name?: string | null
          total_qty_kg?: number
          transport_charges?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "raw_material_purchases_raw_material_type_id_fkey"
            columns: ["raw_material_type_id"]
            isOneToOne: false
            referencedRelation: "raw_material_stock"
            referencedColumns: ["raw_material_type_id"]
          },
          {
            foreignKeyName: "raw_material_purchases_raw_material_type_id_fkey"
            columns: ["raw_material_type_id"]
            isOneToOne: false
            referencedRelation: "raw_material_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "raw_material_purchases_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "raw_material_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      raw_material_suppliers: {
        Row: {
          address: string | null
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
          phone: string | null
          updated_at: string
        }
        Insert: {
          address?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      raw_material_types: {
        Row: {
          created_at: string
          created_by: string | null
          default_pack_kg: number | null
          id: string
          is_active: boolean
          is_recycled_output: boolean
          linked_scrap_type_id: string | null
          name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          default_pack_kg?: number | null
          id?: string
          is_active?: boolean
          is_recycled_output?: boolean
          linked_scrap_type_id?: string | null
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          default_pack_kg?: number | null
          id?: string
          is_active?: boolean
          is_recycled_output?: boolean
          linked_scrap_type_id?: string | null
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "raw_material_types_linked_scrap_type_id_fkey"
            columns: ["linked_scrap_type_id"]
            isOneToOne: false
            referencedRelation: "scrap_stock"
            referencedColumns: ["scrap_type_id"]
          },
          {
            foreignKeyName: "raw_material_types_linked_scrap_type_id_fkey"
            columns: ["linked_scrap_type_id"]
            isOneToOne: false
            referencedRelation: "scrap_types"
            referencedColumns: ["id"]
          },
        ]
      }
      recycling_entries: {
        Row: {
          started_at: string | null
          ended_at: string | null
          created_at: string
          created_by: string | null
          entry_date: string
          id: string
          notes: string | null
          num_bags: number | null
          output_entry_mode: string | null
          output_mode: string
          output_pack_kg: number | null
          pipe_product_id: string | null
          pipe_quantity: number | null
          source_scrap_type_id: string
          total_output_kg: number | null
          updated_at: string
        }
        Insert: {
          started_at?: string | null
          ended_at?: string | null
          created_at?: string
          created_by?: string | null
          entry_date?: string
          id?: string
          notes?: string | null
          num_bags?: number | null
          output_entry_mode?: string | null
          output_mode: string
          output_pack_kg?: number | null
          pipe_product_id?: string | null
          pipe_quantity?: number | null
          source_scrap_type_id: string
          total_output_kg?: number | null
          updated_at?: string
        }
        Update: {
          started_at?: string | null
          ended_at?: string | null
          created_at?: string
          created_by?: string | null
          entry_date?: string
          id?: string
          notes?: string | null
          num_bags?: number | null
          output_entry_mode?: string | null
          output_mode?: string
          output_pack_kg?: number | null
          pipe_product_id?: string | null
          pipe_quantity?: number | null
          source_scrap_type_id?: string
          total_output_kg?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "recycling_entries_pipe_product_id_fkey"
            columns: ["pipe_product_id"]
            isOneToOne: false
            referencedRelation: "finished_goods_stock"
            referencedColumns: ["pipe_product_id"]
          },
          {
            foreignKeyName: "recycling_entries_pipe_product_id_fkey"
            columns: ["pipe_product_id"]
            isOneToOne: false
            referencedRelation: "pipe_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recycling_entries_source_scrap_type_id_fkey"
            columns: ["source_scrap_type_id"]
            isOneToOne: false
            referencedRelation: "scrap_stock"
            referencedColumns: ["scrap_type_id"]
          },
          {
            foreignKeyName: "recycling_entries_source_scrap_type_id_fkey"
            columns: ["source_scrap_type_id"]
            isOneToOne: false
            referencedRelation: "scrap_types"
            referencedColumns: ["id"]
          },
        ]
      }
      salary_attendance: {
        Row: {
          att_date: string
          created_at: string
          created_by: string | null
          id: string
          over_duty: boolean
          status: string
          updated_at: string
          worker_id: string
        }
        Insert: {
          att_date: string
          created_at?: string
          created_by?: string | null
          id?: string
          over_duty?: boolean
          status: string
          updated_at?: string
          worker_id: string
        }
        Update: {
          att_date?: string
          created_at?: string
          created_by?: string | null
          id?: string
          over_duty?: boolean
          status?: string
          updated_at?: string
          worker_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "salary_attendance_worker_id_fkey"
            columns: ["worker_id"]
            isOneToOne: false
            referencedRelation: "salary_workers"
            referencedColumns: ["id"]
          },
        ]
      }
      salary_operator_extra_wages: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          updated_at: string
          work_date: string
          worker_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          updated_at?: string
          work_date: string
          worker_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          updated_at?: string
          work_date?: string
          worker_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "salary_operator_extra_wages_worker_id_fkey"
            columns: ["worker_id"]
            isOneToOne: false
            referencedRelation: "salary_workers"
            referencedColumns: ["id"]
          },
        ]
      }
      salary_operator_production: {
        Row: {
          amount: number | null
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          production_type_id: string
          quantity_kg: number
          rate_per_kg: number
          updated_at: string
          work_date: string
          worker_id: string
        }
        Insert: {
          amount?: never
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          production_type_id: string
          quantity_kg: number
          rate_per_kg: number
          updated_at?: string
          work_date: string
          worker_id: string
        }
        Update: {
          amount?: never
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          production_type_id?: string
          quantity_kg?: number
          rate_per_kg?: number
          updated_at?: string
          work_date?: string
          worker_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "salary_operator_production_production_type_id_fkey"
            columns: ["production_type_id"]
            isOneToOne: false
            referencedRelation: "salary_production_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "salary_operator_production_worker_id_fkey"
            columns: ["worker_id"]
            isOneToOne: false
            referencedRelation: "salary_workers"
            referencedColumns: ["id"]
          },
        ]
      }
      salary_payments: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          id: string
          kind: string
          method: string
          notes: string | null
          paid_on: string
          period_end: string | null
          period_start: string | null
          void_reason: string | null
          voided_at: string | null
          worker_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          method: string
          notes?: string | null
          paid_on: string
          period_end?: string | null
          period_start?: string | null
          void_reason?: string | null
          voided_at?: string | null
          worker_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          method?: string
          notes?: string | null
          paid_on?: string
          period_end?: string | null
          period_start?: string | null
          void_reason?: string | null
          voided_at?: string | null
          worker_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "salary_payments_worker_id_fkey"
            columns: ["worker_id"]
            isOneToOne: false
            referencedRelation: "salary_workers"
            referencedColumns: ["id"]
          },
        ]
      }
      salary_production_types: {
        Row: {
          stock_link: string | null
          created_at: string
          default_rate_per_kg: number
          id: string
          is_active: boolean
          name: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          stock_link?: string | null
          created_at?: string
          default_rate_per_kg?: number
          id?: string
          is_active?: boolean
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          stock_link?: string | null
          created_at?: string
          default_rate_per_kg?: number
          id?: string
          is_active?: boolean
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      salary_rates: {
        Row: {
          created_at: string
          created_by: string | null
          effective_from: string
          id: string
          rate: number
          updated_at: string
          worker_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          effective_from: string
          id?: string
          rate: number
          updated_at?: string
          worker_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          effective_from?: string
          id?: string
          rate?: number
          updated_at?: string
          worker_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "salary_rates_worker_id_fkey"
            columns: ["worker_id"]
            isOneToOne: false
            referencedRelation: "salary_workers"
            referencedColumns: ["id"]
          },
        ]
      }
      salary_workers: {
        Row: {
          category: string
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
          notes: string | null
          phone: string | null
          salary_mode: string
          updated_at: string
        }
        Insert: {
          category: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          phone?: string | null
          salary_mode?: string
          updated_at?: string
        }
        Update: {
          category?: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          phone?: string | null
          salary_mode?: string
          updated_at?: string
        }
        Relationships: []
      }
      sales_entries: {
        Row: {
          bill_id: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          entry_date: string
          id: string
          notes: string | null
          pipe_product_id: string
          quantity: number
          updated_at: string
        }
        Insert: {
          bill_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          entry_date?: string
          id?: string
          notes?: string | null
          pipe_product_id: string
          quantity: number
          updated_at?: string
        }
        Update: {
          bill_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          entry_date?: string
          id?: string
          notes?: string | null
          pipe_product_id?: string
          quantity?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_entries_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "bill_payment_status"
            referencedColumns: ["bill_id"]
          },
          {
            foreignKeyName: "sales_entries_bill_id_fkey"
            columns: ["bill_id"]
            isOneToOne: false
            referencedRelation: "bills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_entries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_ledger_balance"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "sales_entries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_entries_pipe_product_id_fkey"
            columns: ["pipe_product_id"]
            isOneToOne: false
            referencedRelation: "finished_goods_stock"
            referencedColumns: ["pipe_product_id"]
          },
          {
            foreignKeyName: "sales_entries_pipe_product_id_fkey"
            columns: ["pipe_product_id"]
            isOneToOne: false
            referencedRelation: "pipe_products"
            referencedColumns: ["id"]
          },
        ]
      }
      scrap_dealers: {
        Row: {
          address: string | null
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
          phone: string | null
          updated_at: string
        }
        Insert: {
          address?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      scrap_purchases: {
        Row: {
          cost: number | null
          created_at: string
          created_by: string | null
          entry_date: string
          extra_charges: number
          id: string
          notes: string | null
          price_per_kg: number | null
          quantity_kg: number
          scrap_dealer_id: string | null
          scrap_type_id: string
          transport_charges: number
          updated_at: string
        }
        Insert: {
          cost?: number | null
          created_at?: string
          created_by?: string | null
          entry_date?: string
          extra_charges?: number
          id?: string
          notes?: string | null
          price_per_kg?: number | null
          quantity_kg: number
          scrap_dealer_id?: string | null
          scrap_type_id: string
          transport_charges?: number
          updated_at?: string
        }
        Update: {
          cost?: number | null
          created_at?: string
          created_by?: string | null
          entry_date?: string
          extra_charges?: number
          id?: string
          notes?: string | null
          price_per_kg?: number | null
          quantity_kg?: number
          scrap_dealer_id?: string | null
          scrap_type_id?: string
          transport_charges?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scrap_purchases_scrap_dealer_id_fkey"
            columns: ["scrap_dealer_id"]
            isOneToOne: false
            referencedRelation: "scrap_dealers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scrap_purchases_scrap_type_id_fkey"
            columns: ["scrap_type_id"]
            isOneToOne: false
            referencedRelation: "scrap_stock"
            referencedColumns: ["scrap_type_id"]
          },
          {
            foreignKeyName: "scrap_purchases_scrap_type_id_fkey"
            columns: ["scrap_type_id"]
            isOneToOne: false
            referencedRelation: "scrap_types"
            referencedColumns: ["id"]
          },
        ]
      }
      scrap_types: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          loss_pct: number
          name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          loss_pct?: number
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          loss_pct?: number
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      stock_check_manual_rates: {
        Row: {
          count_id: string
          created_at: string
          created_by: string | null
          rate_per_kg: number
          raw_material_type_id: string
          updated_at: string
        }
        Insert: {
          count_id: string
          created_at?: string
          created_by?: string | null
          rate_per_kg: number
          raw_material_type_id: string
          updated_at?: string
        }
        Update: {
          count_id?: string
          created_at?: string
          created_by?: string | null
          rate_per_kg?: number
          raw_material_type_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_check_manual_rates_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "stock_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_check_manual_rates_raw_material_type_id_fkey"
            columns: ["raw_material_type_id"]
            isOneToOne: false
            referencedRelation: "raw_material_types"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_check_my_costs: {
        Row: {
          count_id: string
          created_at: string
          created_by: string | null
          electricity_pipe_rate: number
          electricity_recycled_rate: number
          extra_costs: Json
          include_app_expenses: boolean
          operator_pipe_rate: number
          operator_recycled_rate: number
          updated_at: string
        }
        Insert: {
          count_id: string
          created_at?: string
          created_by?: string | null
          electricity_pipe_rate?: number
          electricity_recycled_rate?: number
          extra_costs?: Json
          include_app_expenses?: boolean
          operator_pipe_rate?: number
          operator_recycled_rate?: number
          updated_at?: string
        }
        Update: {
          count_id?: string
          created_at?: string
          created_by?: string | null
          electricity_pipe_rate?: number
          electricity_recycled_rate?: number
          extra_costs?: Json
          include_app_expenses?: boolean
          operator_pipe_rate?: number
          operator_recycled_rate?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_check_my_costs_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: true
            referencedRelation: "stock_counts"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_count_items: {
        Row: {
          reason: string | null
          count_id: string
          created_at: string
          entry_mode: string
          id: string
          num_bags: number | null
          pack_kg: number | null
          quantity_kg: number
          raw_material_type_id: string
          updated_at: string
        }
        Insert: {
          reason?: string | null
          count_id: string
          created_at?: string
          entry_mode: string
          id?: string
          num_bags?: number | null
          pack_kg?: number | null
          quantity_kg: number
          raw_material_type_id: string
          updated_at?: string
        }
        Update: {
          reason?: string | null
          count_id?: string
          created_at?: string
          entry_mode?: string
          id?: string
          num_bags?: number | null
          pack_kg?: number | null
          quantity_kg?: number
          raw_material_type_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_count_items_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "stock_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_items_raw_material_type_id_fkey"
            columns: ["raw_material_type_id"]
            isOneToOne: false
            referencedRelation: "raw_material_stock"
            referencedColumns: ["raw_material_type_id"]
          },
          {
            foreignKeyName: "stock_count_items_raw_material_type_id_fkey"
            columns: ["raw_material_type_id"]
            isOneToOne: false
            referencedRelation: "raw_material_types"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_counts: {
        Row: {
          count_time: string | null
          count_date: string
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          updated_at: string
        }
        Insert: {
          count_time?: string | null
          count_date: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          updated_at?: string
        }
        Update: {
          count_time?: string | null
          count_date?: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      supplier_ledger_transactions: {
        Row: {
          amount: number
          bank_account: string | null
          created_at: string
          customer_ledger_txn_id: string | null
          created_by: string | null
          date: string
          id: string
          note: string | null
          paid_by: string | null
          paid_to: string | null
          party_type: string
          payment_app: string | null
          payment_mode: string | null
          reference_no: string | null
          scrap_dealer_id: string | null
          supplier_id: string | null
          type: string
          updated_at: string
        }
        Insert: {
          amount: number
          bank_account?: string | null
          created_at?: string
          customer_ledger_txn_id?: string | null
          created_by?: string | null
          date?: string
          id?: string
          note?: string | null
          paid_by?: string | null
          paid_to?: string | null
          party_type: string
          payment_app?: string | null
          payment_mode?: string | null
          reference_no?: string | null
          scrap_dealer_id?: string | null
          supplier_id?: string | null
          type: string
          updated_at?: string
        }
        Update: {
          amount?: number
          bank_account?: string | null
          created_at?: string
          customer_ledger_txn_id?: string | null
          created_by?: string | null
          date?: string
          id?: string
          note?: string | null
          paid_by?: string | null
          paid_to?: string | null
          party_type?: string
          payment_app?: string | null
          payment_mode?: string | null
          reference_no?: string | null
          scrap_dealer_id?: string | null
          supplier_id?: string | null
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_ledger_transactions_scrap_dealer_id_fkey"
            columns: ["scrap_dealer_id"]
            isOneToOne: false
            referencedRelation: "scrap_dealers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_ledger_transactions_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "raw_material_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      bill_payment_status: {
        Row: {
          bill_id: string | null
          customer_id: string | null
          due_amount: number | null
          grand_total: number | null
          paid_amount: number | null
          payment_status: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bills_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_ledger_balance"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "bills_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_ledger_balance: {
        Row: {
          balance: number | null
          customer_id: string | null
          name: string | null
          phone: string | null
          total_due: number | null
          total_received: number | null
        }
        Relationships: []
      }
      finished_goods_stock: {
        Row: {
          current_stock: number | null
          diameter_inches: number | null
          is_active: boolean | null
          is_low_stock: boolean | null
          low_stock_threshold: number | null
          opening_qty: number | null
          pipe_product_id: string | null
          produced_qty: number | null
          recycled_produced_qty: number | null
          sold_qty: number | null
          weight_kg: number | null
        }
        Relationships: []
      }
      salary_operator_weekly_earnings: {
        Row: {
          amount: number | null
          week_start: string | null
          worker_id: string | null
        }
        Relationships: []
      }
      raw_material_stock: {
        Row: {
          current_stock: number | null
          is_active: boolean | null
          is_low_stock: boolean | null
          is_recycled_output: boolean | null
          last_count_date: string | null
          last_count_kg: number | null
          low_stock_threshold: number | null
          name: string | null
          opening_kg: number | null
          purchased_kg: number | null
          raw_material_type_id: string | null
          recycled_output_kg: number | null
          returned_kg: number | null
        }
        Relationships: []
      }
      scrap_stock: {
        Row: {
          consumed_kg: number | null
          current_stock: number | null
          factory_waste_kg: number | null
          is_active: boolean | null
          is_low_stock: boolean | null
          low_stock_threshold: number | null
          name: string | null
          opening_kg: number | null
          purchased_kg: number | null
          scrap_type_id: string | null
          recycled_output_kg: number | null
          loss_pct: number | null
        }
        Relationships: []
      }
      supplier_ledger_balance: {
        Row: {
          balance: number | null
          is_active: boolean | null
          name: string | null
          party_id: string | null
          party_type: string | null
          phone: string | null
          total_paid: number | null
          total_purchased: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      resync_bill_sales: {
        Args: { p_bill_id: string }
        Returns: undefined
      }
      rpc_bill_sales_mismatches: {
        Args: never
        Returns: {
          bill_date: string
          bill_id: string
          bill_number: string
          bill_pcs: number
          customer_name: string
          diameter_inches: number
          pipe_product_id: string
          stock_pcs: number
          weight_kg: number
        }[]
      }
      rpc_daily_stock_movement: {
        Args: { p_from: string; p_to: string }
        Returns: {
          closing: number
          counted: number | null
          day: string
          diameter_inches: number | null
          inward: number
          item_id: string
          item_kind: string
          item_name: string | null
          opening: number
          outward: number
          weight_kg: number | null
        }[]
      }
      rpc_possible_duplicate_recycling: {
        Args: { p_from: string; p_to: string }
        Returns: {
          first_date: string
          first_id: string
          first_kg: number
          runs_overlap: boolean
          same_kg: boolean
          scrap_name: string
          second_date: string
          second_id: string
          second_kg: number
          source_scrap_type_id: string
        }[]
      }
      rpc_production_reconciliation: {
        Args: { p_from: string; p_to: string }
        Returns: {
          day: string
          operator_kg: number
          stock_kg: number
          stock_link: string
        }[]
      }
      add_production_quantities_batch: {
        Args: { p_rows: Json }
        Returns: {
          created_at: string
          created_by: string | null
          entry_date: string
          id: string
          notes: string | null
          pipe_product_id: string
          quantity: number
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "production_entries"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      add_production_quantity: {
        Args: {
          p_entry_date: string
          p_notes?: string
          p_pipe_product_id: string
          p_quantity: number
        }
        Returns: {
          created_at: string
          created_by: string | null
          entry_date: string
          id: string
          notes: string | null
          pipe_product_id: string
          quantity: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "production_entries"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      add_sales_quantities_batch: {
        Args: { p_rows: Json }
        Returns: {
          bill_id: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          entry_date: string
          id: string
          notes: string | null
          pipe_product_id: string
          quantity: number
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "sales_entries"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      add_sales_quantity: {
        Args: {
          p_customer_id: string
          p_entry_date: string
          p_notes?: string
          p_pipe_product_id: string
          p_quantity: number
        }
        Returns: {
          bill_id: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          entry_date: string
          id: string
          notes: string | null
          pipe_product_id: string
          quantity: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "sales_entries"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_bill_with_sales: {
        Args: { p_bill: Json }
        Returns: {
          bill_date: string
          bill_number: string
          created_at: string
          customer_address: string | null
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          discount: number
          grand_total: number
          id: string
          line_items: Json
          notes: string | null
          status: string
          subtotal: number
          tax: number
          transport_charges: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "bills"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_bill_with_sales: {
        Args: { p_bill: Json }
        Returns: {
          bill_date: string
          bill_number: string
          created_at: string
          customer_address: string | null
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          discount: number
          grand_total: number
          id: string
          line_items: Json
          notes: string | null
          status: string
          subtotal: number
          tax: number
          transport_charges: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "bills"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      expense_allocations: {
        Args: { p_from: string; p_to: string }
        Returns: {
          allocated_amount: number
          allocated_units: number
          amount: number
          category_id: string
          category_name: string
          entry_date: string
          expense_id: string
          in_production_cost: boolean
          is_salary: boolean
          notes: string
          overlap_days: number
          period_days: number
          period_end: string
          period_start: string
          period_type: string
          units: number
        }[]
      }
      generate_next_bill_number: { Args: never; Returns: string }
      move_entries_date: {
        Args: {
          p_new_date: string
          p_production_ids: string[]
          p_recycling_ids: string[]
        }
        Returns: {
          merged: number
          moved: number
        }[]
      }
      next_free_bill_number: { Args: never; Returns: string }
      normalize_phone: { Args: { raw: string }; Returns: string }
      purchase_return_amount: {
        Args: {
          p_cost: number
          p_price_per_kg: number
          p_qty: number
          p_total_qty: number
        }
        Returns: number
      }
      raw_material_inflow_kg: {
        Args: { p_material_id: string; p_upto: string }
        Returns: number
      }
      record_customer_payment_to_supplier: {
        Args: { p: Json }
        Returns: Database["public"]["Tables"]["ledger_transactions"]["Row"]
      }
      rpc_collections_by_mode: {
        Args: { p_from: string; p_to: string }
        Returns: {
          cash_total: number
          combined_total: number
          online_total: number
          to_supplier_total: number
        }[]
      }
      rpc_customer_passbook: {
        Args: { p_customer_id: string }
        Returns: {
          amount: number
          bill_id: string
          bill_number: string
          bill_total_kg: number
          created_at: string
          entry_date: string
          id: string
          note: string
          paid_to_party_id: string
          paid_to_party_name: string
          paid_to_party_type: string
          payment_app: string
          payment_mode: string
          running_balance: number
          type: string
        }[]
      }
      rpc_daily_series: {
        Args: { p_from: string; p_to: string }
        Returns: {
          entry_date: string
          produced_kg: number
          sold_kg: number
        }[]
      }
      rpc_expected_raw_material_stock: {
        Args: { p_date: string; p_time?: string | null }
        Returns: {
          expected_kg: number
          raw_material_type_id: string
        }[]
      }
      rpc_period_material_cost: {
        Args: { p_from: string; p_to: string }
        Returns: {
          consumed_cost: number
          consumed_kg: number
          covered_from: string
          covered_produced_kg: number
          covered_to: string
          is_estimated: boolean
          material_name: string
          raw_material_type_id: string
          unpriced_kg: number
        }[]
      }
      rpc_production_totals_by_product: {
        Args: { p_from: string; p_to: string }
        Returns: {
          diameter_inches: number
          pipe_product_id: string
          total_pcs: number
          weight_kg: number
        }[]
      }
      rpc_raw_purchases_by_type: {
        Args: { p_from: string; p_to: string }
        Returns: {
          label: string
          quantity: number
        }[]
      }
      rpc_report_sums: {
        Args: { p_from: string; p_to: string }
        Returns: {
          factory_waste_kg: number
          raw_purchased_kg: number
          recycling_entry_count: number
          recycling_output_kg: number
          scrap_purchased_kg: number
        }[]
      }
      rpc_sales_totals_by_customer_product: {
        Args: { p_from: string; p_to: string }
        Returns: {
          customer_id: string
          customer_name: string
          diameter_inches: number
          pipe_product_id: string
          total_pcs: number
          weight_kg: number
        }[]
      }
      rpc_sales_totals_by_product: {
        Args: { p_from: string; p_to: string }
        Returns: {
          diameter_inches: number
          pipe_product_id: string
          total_pcs: number
          weight_kg: number
        }[]
      }
      rpc_stock_check_overheads: {
        Args: { p_from: string; p_to: string }
        Returns: {
          amount: number
          category_id: string
          category_name: string
          count_id: string
          is_salary: boolean
          units: number
        }[]
      }
      rpc_stock_check_production: {
        Args: { p_from: string; p_to: string }
        Returns: {
          count_id: string
          diameter_inches: number
          kg: number
          pcs: number
          pipe_product_id: string
          weight_kg: number
        }[]
      }
      rpc_stock_check_report: {
        Args: { p_from: string; p_to: string }
        Returns: {
          closing_kg: number
          consumed_cost: number
          consumed_kg: number
          count_date: string
          count_id: string
          factory_waste_kg: number
          is_recycled_output: boolean
          material_name: string
          opening_count_date: string
          opening_kg: number
          prev_count_date: string
          produced_kg: number
          purchased_kg: number
          raw_material_type_id: string
          recycled_kg: number
          returned_kg: number
          unpriced_kg: number
        }[]
      }
      rpc_supplier_passbook: {
        Args: { p_party_id: string; p_party_type: string }
        Returns: {
          amount: number
          bank_account: string
          created_at: string
          entry_date: string
          id: string
          item_name: string
          kind: string
          note: string
          paid_by: string
          paid_by_customer_id: string
          paid_by_customer_name: string
          paid_to: string
          payment_app: string
          payment_mode: string
          price_per_kg: number
          quantity_kg: number
          reference_no: string
          running_balance: number
        }[]
      }
      rpc_supplier_payments_by_mode: {
        Args: { p_from: string; p_to: string }
        Returns: {
          cash_deposit_total: number
          cash_total: number
          combined_total: number
          online_total: number
        }[]
      }
      rpc_today_summary: {
        Args: { p_date: string }
        Returns: {
          produced_kg: number
          produced_pcs: number
          purchase_count: number
          recycling_output_kg: number
          sold_kg: number
          sold_pcs: number
        }[]
      }
      save_stock_check_manual_rates: {
        Args: { p_count_id: string; p_rates: Json }
        Returns: undefined
      }
      save_stock_check_my_costs: {
        Args: { p_costs: Json; p_count_id: string; p_rates: Json }
        Returns: undefined
      }
      save_stock_count: {
        Args: { p_date: string; p_items: Json; p_notes: string; p_time?: string | null }
        Returns: {
          count_date: string
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "stock_counts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      [_ in never]: never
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

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const

