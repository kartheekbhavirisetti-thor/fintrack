import type { CurrencyCode, TransactionStatus, TransactionType } from "@/lib/finance";

export type ThemePreference = "light" | "dark" | "system";
export type StatementImportStatus = "uploaded" | "completed" | "failed";

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string;
          currency: CurrencyCode;
          theme: ThemePreference;
          opening_balance: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name?: string;
          currency?: CurrencyCode;
          theme?: ThemePreference;
          opening_balance?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string;
          currency?: CurrencyCode;
          theme?: ThemePreference;
          opening_balance?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      statement_imports: {
        Row: {
          id: string;
          user_id: string;
          file_name: string;
          storage_path: string;
          file_size_bytes: number;
          mime_type: string;
          row_count: number;
          imported_count: number;
          skipped_count: number;
          status: StatementImportStatus;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          file_name: string;
          storage_path: string;
          file_size_bytes: number;
          mime_type?: string;
          row_count?: number;
          imported_count?: number;
          skipped_count?: number;
          status?: StatementImportStatus;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          file_name?: string;
          storage_path?: string;
          file_size_bytes?: number;
          mime_type?: string;
          row_count?: number;
          imported_count?: number;
          skipped_count?: number;
          status?: StatementImportStatus;
          created_at?: string;
        };
        Relationships: [];
      };
      transactions: {
        Row: {
          id: string;
          user_id: string;
          description: string;
          amount: number;
          currency: CurrencyCode;
          type: TransactionType;
          category: string;
          date: string;
          payment_method: string;
          status: TransactionStatus;
          notes: string;
          import_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          description: string;
          amount: number;
          currency?: CurrencyCode;
          type: TransactionType;
          category: string;
          date: string;
          payment_method: string;
          status?: TransactionStatus;
          notes?: string;
          import_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          description?: string;
          amount?: number;
          currency?: CurrencyCode;
          type?: TransactionType;
          category?: string;
          date?: string;
          payment_method?: string;
          status?: TransactionStatus;
          notes?: string;
          import_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "transactions_import_id_fkey";
            columns: ["import_id"];
            isOneToOne: false;
            referencedRelation: "statement_imports";
            referencedColumns: ["id"];
          },
        ];
      };
      budgets: {
        Row: {
          id: string;
          user_id: string;
          category: string;
          monthly_limit: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          category: string;
          monthly_limit: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          category?: string;
          monthly_limit?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      goals: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          target_amount: number;
          current_amount: number;
          target_date: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          target_amount: number;
          current_amount?: number;
          target_date: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          target_amount?: number;
          current_amount?: number;
          target_date?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

export type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];
export type TransactionRow = Database["public"]["Tables"]["transactions"]["Row"];
export type BudgetRow = Database["public"]["Tables"]["budgets"]["Row"];
export type GoalRow = Database["public"]["Tables"]["goals"]["Row"];
export type StatementImportRow = Database["public"]["Tables"]["statement_imports"]["Row"];
