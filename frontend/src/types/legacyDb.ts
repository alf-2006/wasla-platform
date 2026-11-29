/**
 * عقود جداول ودوال قاعدة البيانات القديمة (قبل migration 0020).
 * استُبدلت في 0020 بجدول member_custom_fields وروابط الدعوة الرسمية (member_registration_invites).
 * تُستخدم هذه الأنواع حصرياً في مسارات التوافق القديمة (pre-0020) لمنع أي any casts.
 */

export type LegacyMemberInfoField = {
  id: number;
  label: string;
  field_type: string;
  options: unknown;
  help_text: string | null;
  is_required: boolean;
  is_active: boolean;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type LegacyMemberInfoFieldInsert = {
  id?: number;
  label: string;
  field_type: string;
  options?: unknown;
  help_text?: string | null;
  is_required?: boolean;
  is_active?: boolean;
  sort_order?: number;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type LegacyMemberInfoFieldUpdate = Partial<LegacyMemberInfoFieldInsert>;

export type LegacyMemberInfoSubmission = {
  id: number;
  member_id: number;
  values: Record<string, unknown>;
  created_at: string;
  rating?: number | null;
  comment?: string | null;
};

export type LegacyMemberInfoSubmissionInsert = {
  id?: number;
  member_id: number;
  values: Record<string, unknown>;
  created_at?: string;
  rating?: number | null;
  comment?: string | null;
};

export type LegacyMemberInfoSubmissionUpdate = Partial<LegacyMemberInfoSubmissionInsert>;

export type LegacyPre0020Database = {
  public: {
    Tables: {
      member_info_fields: {
        Row: LegacyMemberInfoField;
        Insert: LegacyMemberInfoFieldInsert;
        Update: LegacyMemberInfoFieldUpdate;
        Relationships: [];
      };
      member_info_submissions: {
        Row: LegacyMemberInfoSubmission;
        Insert: LegacyMemberInfoSubmissionInsert;
        Update: LegacyMemberInfoSubmissionUpdate;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      get_member_info_form: {
        Args: { p_member_id: number; p_device_token: string };
        Returns: {
          fields?: unknown[];
          submissions?: unknown[];
        };
      };
      submit_member_info: {
        Args: {
          p_member_id: number;
          p_device_token: string;
          p_values: Record<string, unknown>;
        };
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
