// =====================================================
// أنواع بيانات قاعدة بيانات المنصة (Supabase / PostgreSQL)
// المصدر: supabase_setup.sql — MUST يطابق السكيما دائماً
// =====================================================

export type Member = {
  id: number;
  created_at: string;
  email: string;
  full_name: string;
  completion_rank: number | null;
  /** ملاحظات الإدارة الخاصة بالعضو — ليست فرقاً، النظام كله فريق واحد */
  team_notes: string | null;
  residence: string | null;
  work_conditions: string | null;
  bio: string | null;
  phone: string | null;
  device: string | null;
  gender: string | null;
  meeting_attendance: string | null;
  work_status: string | null;
  can_go_alexandria: boolean;
  bonus_infinite: boolean;
  session_token: string | null;
  /** قيم الحقول المخصصة الديناميكية لكل عضو { [fieldId]: value } */
  custom_fields: Record<string, string | number | boolean | null>;
  /** اشتراك إشعارات الويب للأجهزة أو المتصفح */
  push_subscription: Record<string, unknown> | null;
}

export type MemberInsert = Omit<
  Member,
  'id' | 'created_at' | 'bonus_infinite' | 'session_token' | 'custom_fields' | 'push_subscription'
> & {
  completion_rank?: number | null;
  team_notes?: string | null;
  residence?: string | null;
  work_conditions?: string | null;
  bio?: string | null;
  phone?: string | null;
  device?: string | null;
  gender?: string | null;
  meeting_attendance?: string | null;
  work_status?: string | null;
  can_go_alexandria?: boolean;
  session_token?: string | null;
  custom_fields?: Record<string, string | number | boolean | null>;
  push_subscription?: Record<string, unknown> | null;
};
export type MemberUpdate = Partial<MemberInsert> & { id: Member['id'] };

/** Self-service excludes email updates, private admin fields and authorization state. */
export type MemberSelfProfile = Pick<Member,
  'id' | 'email' | 'full_name' | 'phone' | 'residence' | 'work_conditions' |
  'bio' | 'device' | 'gender' | 'can_go_alexandria' | 'custom_fields'
>;
export type MemberSelfProfilePatch = Partial<Omit<MemberSelfProfile, 'id' | 'email'>>;
export type MemberSelfProfileContext = {
  profile: MemberSelfProfile;
  custom_fields: MemberCustomField[];
};

export type MemberCustomFieldType = 'short_text' | 'long_text' | 'number' | 'date' | 'yes_no' | 'select';

export type MemberCustomField = {
  id: number;
  label: string;
  field_type: MemberCustomFieldType;
  options: string[];
  placeholder: string;
  show_in_card: boolean;
  is_required: boolean;
  is_active: boolean;
  sort_order: number;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type MemberCustomFieldInsert = Omit<MemberCustomField, 'id' | 'created_at' | 'updated_at'> & {
  updated_at?: string;
};

export type TaskStatus = 'pending' | 'in_progress' | 'under_review' | 'approved' | 'revision_requested';

/** حالة تتبع عضو داخل مهمة */
export interface TaskTrackingEntry {
  status: TaskStatus;
  note?: string;
  submission_url?: string;
  updated_at?: string;
  /** ملاحظة الإدارة أو مسؤول الفريق عند طلب تعديل (منفصلة عن ملاحظة العضو — migration 0030) */
  admin_feedback?: string;
  /** عدد جولات التعديل المطلوبة (migration 0030) */
  revision_count?: number;
  last_submitted_at?: string;
  /** البونص الممنوح فعلياً عند الاعتماد (migration 0012) */
  bonus_awarded?: number;
  /** النقاط التي زادت فعلياً بعد حد 100، لعكس الاعتماد بدقة */
  rank_awarded?: number;
  bonus_note_id?: number | null;
  approval_reversal_reason?: string;
  approval_reversed_at?: string;
  approval_reversed_by?: string;
}

export type SubmissionEventType =
  | 'submitted'
  | 'revision_requested'
  | 'resubmitted'
  | 'approved'
  | 'approval_revoked'
  | 'lead_note';

export interface TaskSubmissionEvent {
  id: number;
  task_id: number;
  member_id: number;
  round_number: number;
  event_type: SubmissionEventType;
  actor_type: 'member' | 'admin' | 'team_lead';
  actor_name: string;
  submission_url: string | null;
  message: string;
  created_at: string;
}

export type Task = {
  id: number;
  created_at: string;
  title: string;
  description: string | null;
  has_deadline: boolean;
  deadline_date: string | null;
  /** JSONB: مصفوفة أرقام أعضاء أو "ALL" */
  assigned_to: string[] | string | null;
  /** JSONB: { [memberId: string]: TaskTrackingEntry } */
  tracking: Record<string, TaskTrackingEntry> | null;
  /** بونص يُمنح لكل عضو عند اعتماد تسليمه (0-50) — migration 0012 */
  bonus_points: number;
  /** الفرق الداخلية المستهدفة — migration 0026 (الخادم يوسّعها في assigned_to) */
  target_team_ids?: number[];
  /** بوابة العضو فقط: أسماء فرق المهمة اللي العضو فيها — migration 0026 */
  team_names?: string[];
}

export type TaskInsert = Omit<Task, 'id' | 'created_at' | 'bonus_points' | 'team_names'> & {
  description?: string | null;
  has_deadline?: boolean;
  deadline_date?: string | null;
  assigned_to?: string[] | string | null;
  tracking?: Record<string, TaskTrackingEntry> | null;
  bonus_points?: number;
};
export type TaskUpdate = Partial<TaskInsert> & { id: Task['id'] };

export type Note = {
  id: number;
  created_at: string;
  text: string;
  author: string | null;
  author_role: string | null;
  date: string | null;
  target_member_id: number | null;
  target_name: string | null;
  source_task_id: number | null;
  source_member_id: number | null;
}

export type NoteInsert = Omit<Note, 'id' | 'created_at' | 'source_task_id' | 'source_member_id'> & {
  author?: string | null;
  author_role?: string | null;
  date?: string | null;
  target_member_id?: number | null;
  target_name?: string | null;
  source_task_id?: number | null;
  source_member_id?: number | null;
};

// ===== أنواع بيانات نظام الإعلامات =====
export type AnnouncementPriority = 'low' | 'normal' | 'high' | 'urgent';

export type AnnouncementTargetAudience = {
  type: 'all';
} | {
  type: 'specific';
  member_ids: number[];
  /** فرق داخلية مستهدفة — الخادم يضيف أعضاءها لـ member_ids (migration 0026) */
  team_ids?: number[];
};

export type Announcement = {
  id: number;
  created_at: string;
  title: string;
  content: string;
  target_audience: AnnouncementTargetAudience;
  priority: AnnouncementPriority;
  send_push: boolean;
  send_whatsapp: boolean;
  whatsapp_sent_at: string | null;
  whatsapp_sent_count: number;
  whatsapp_errors: any[];
  expires_at: string | null;
  is_active: boolean;
  created_by: string | null;
  read_receipts: Record<string, { read_at?: string; dismissed_at?: string }>;
};

export type AnnouncementInsert = Omit<Announcement, 'id' | 'created_at' | 'read_receipts' | 'whatsapp_sent_at' | 'whatsapp_sent_count' | 'whatsapp_errors'>;

export type MemberAnnouncement = {
  id: number;
  created_at: string;
  title: string;
  content: string;
  priority: AnnouncementPriority;
  is_read: boolean;
  is_dismissed: boolean;
};

export type AnnouncementStats = {
  total_recipients: number;
  read_count: number;
  dismissed_count: number;
  pending_count: number;
  viewed_count: number;
};

/** صف تفصيلي لعضو واحد داخل تقرير إعلان (للإدارة فقط — بلا أعمدة حساسة) */
export type AnnouncementMemberDetail = {
  member_id: number;
  full_name: string;
  email: string;
  viewed_at: string | null;
  last_viewed_at: string | null;
  view_count: number;
  read_at: string | null;
  dismissed_at: string | null;
};

export type AdminRole = 'owner' | 'admin';

export type AdminPermission =
  | 'dashboard'
  | 'members'
  | 'tasks'
  | 'evaluations'
  | 'ranking'
  | 'notes'
  | 'announcements'
  | 'whatsapp'
  | 'ai_assistant';

export type AdminPermissions = Record<AdminPermission, boolean> & {
  member_info?: boolean;
};

export interface AdminAccess {
  is_admin: boolean;
  is_owner: boolean;
  role: AdminRole | null;
  email: string | null;
  permissions: Partial<AdminPermissions>;
}

export interface AdminAccount {
  user_id: string;
  email: string;
  role: AdminRole;
  created_at: string;
  created_by: string | null;
  permissions: AdminPermissions;
}

export type AdminAccountRow = {
  user_id: string;
  role: AdminRole;
  created_at: string;
  created_by: string | null;
  permissions: AdminPermissions;
};

export type AdminAccountInsert = {
  user_id: string;
  role: AdminRole;
  created_at?: string;
  created_by?: string | null;
  permissions?: AdminPermissions;
};

export type AdminAccountUpdate = Partial<AdminAccountInsert>;

// ===== إعدادات واتساب (whatsapp_settings) =====
export type WhatsAppSettings = {
  id: number;
  enabled: boolean;
  updated_at: string;
  updated_by: string | null;
};

export type WhatsAppSettingsInsert = {
  id?: number;
  enabled?: boolean;
  updated_at?: string;
  updated_by?: string | null;
};

export type WhatsAppSettingsUpdate = Partial<WhatsAppSettingsInsert>;

// ===== جلسات الأجهزة (member_device_sessions) =====
export type MemberDeviceSession = {
  member_id: number;
  token_hash: string;
  created_at: string;
  last_seen_at: string;
};

export type MemberDeviceSessionInsert = {
  member_id: number;
  token_hash: string;
  created_at?: string;
  last_seen_at?: string;
};

export type MemberDeviceSessionUpdate = Partial<MemberDeviceSessionInsert>;

// ===== سجل أحداث البونص غير المحدود (member_infinite_bonus_events) =====
export type MemberInfiniteBonusEvent = {
  id: number;
  member_id: number;
  member_name: string;
  member_email: string;
  enabled: boolean;
  reason: string;
  actor_user_id: string;
  actor_email: string;
  occurred_at: string;
};

export type MemberInfiniteBonusEventInsert = {
  member_id: number;
  member_name: string;
  member_email: string;
  enabled: boolean;
  reason: string;
  actor_user_id: string;
  actor_email: string;
  occurred_at?: string;
};

export type MemberInfiniteBonusEventUpdate = Partial<MemberInfiniteBonusEventInsert>;

// ===== دعوات تسجيل الأعضاء (member_registration_invites) =====
export type MemberRegistrationInvite = {
  id: number;
  token_hash: string;
  note: string;
  expires_at: string;
  used_at: string | null;
  registered_member_id: number | null;
  is_revoked: boolean;
  created_by: string | null;
  created_at: string;
};

export type MemberRegistrationInviteInsert = {
  token_hash: string;
  note?: string;
  expires_at?: string;
  used_at?: string | null;
  registered_member_id?: number | null;
  is_revoked?: boolean;
  created_by?: string | null;
  created_at?: string;
};

export type MemberRegistrationInviteUpdate = Partial<MemberRegistrationInviteInsert>;

// ===== تقييمات الأداء الرسمية للأعضاء (member_evaluations) =====
export type EvaluationGrade =
  | 'excellent'
  | 'very_good'
  | 'good'
  | 'needs_improvement'
  | 'warning';

export type MemberEvaluation = {
  id: number;
  created_at: string;
  member_id: number;
  title: string;
  grade: EvaluationGrade;
  points: number;
  feedback: string;
  evaluator_name: string;
  bonus_note_id: number | null;
  viewed_at: string | null;
  read_at: string | null;
  created_by: string | null;
};

export type MemberEvaluationInsert = {
  member_id: number;
  title: string;
  grade?: EvaluationGrade;
  points?: number;
  feedback: string;
  evaluator_name?: string;
  bonus_note_id?: number | null;
  viewed_at?: string | null;
  read_at?: string | null;
  created_by?: string | null;
};

export type MemberEvaluationUpdate = Partial<MemberEvaluationInsert>;

/** نتيجة دالة تسجيل دخول العضو (RPC محصورة بالأعمدة العامة فقط — بلا session_token) */
export type MemberLookupRow = Pick<
  Member,
  'id' | 'created_at' | 'email' | 'full_name' | 'completion_rank' | 'bio' | 'device' | 'meeting_attendance' | 'work_status' | 'can_go_alexandria'
>;

/** نتيجة دالة الاعتماد الذرّي */
export interface ApproveTaskResult {
  task_id: number;
  member_id: number;
  status: 'approved';
  completion_rank: number | null;
  bonus_awarded?: number;
  rank_awarded?: number;
  total_bonus?: number;
}

export interface RevokeTaskApprovalResult {
  task_id: number;
  member_id: number;
  status: 'revision_requested';
  completion_rank: number;
  rank_reversed: number;
  bonus_reversed: number;
}

export type MemberInviteContextResult =
  | {
      valid: false;
      reason: 'INVALID_TOKEN' | 'EXPIRED_OR_USED' | string;
      note?: undefined;
      expires_at?: undefined;
      custom_fields?: undefined;
    }
  | {
      valid: true;
      note: string;
      expires_at: string;
      custom_fields: Array<{
        id: number;
        label: string;
        field_type: string;
        options: unknown;
        placeholder: string;
        show_in_card: boolean;
        is_required: boolean;
        sort_order: number;
      }>;
      reason?: undefined;
    };

// ===== الفرق الداخلية (هجرة 0025) — العضو ممكن يكون في أكثر من فريق =====
export type InternalTeam = {
  id: number;
  name: string;
  description: string;
  /** المسؤول اختياري، ولازم يكون عضو في نفس الفريق */
  lead_member_id: number | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
};
export type InternalTeamMember = {
  team_id: number;
  member_id: number;
  added_at: string;
};
/** فريق العضو كما يظهر في بوابة الأعضاء */
export type MemberInternalTeam = {
  team_id: number;
  name: string;
  description: string;
  is_lead: boolean;
  lead_name: string | null;
  member_count: number;
};
export interface Database {
  public: {
    Tables: {
      members: { Row: Member; Insert: MemberInsert; Update: Partial<MemberInsert>; Relationships: [] };
      member_custom_fields: { Row: MemberCustomField; Insert: MemberCustomFieldInsert; Update: Partial<MemberCustomFieldInsert>; Relationships: [] };
      tasks: { Row: Task; Insert: TaskInsert; Update: Partial<TaskInsert>; Relationships: [] };
      notes: { Row: Note; Insert: NoteInsert; Update: Partial<NoteInsert>; Relationships: [] };
      announcements: { Row: Announcement; Insert: AnnouncementInsert; Update: Partial<AnnouncementInsert>; Relationships: [] };
      whatsapp_settings: { Row: WhatsAppSettings; Insert: WhatsAppSettingsInsert; Update: WhatsAppSettingsUpdate; Relationships: [] };
      member_device_sessions: { Row: MemberDeviceSession; Insert: MemberDeviceSessionInsert; Update: MemberDeviceSessionUpdate; Relationships: [] };
      admin_accounts: { Row: AdminAccountRow; Insert: AdminAccountInsert; Update: AdminAccountUpdate; Relationships: [] };
      member_infinite_bonus_events: { Row: MemberInfiniteBonusEvent; Insert: MemberInfiniteBonusEventInsert; Update: MemberInfiniteBonusEventUpdate; Relationships: [] };
      member_registration_invites: { Row: MemberRegistrationInvite; Insert: MemberRegistrationInviteInsert; Update: MemberRegistrationInviteUpdate; Relationships: [] };
      member_evaluations: { Row: MemberEvaluation; Insert: MemberEvaluationInsert; Update: MemberEvaluationUpdate; Relationships: [] };
      /** الكتابة عبر admin_save_internal_team فقط؛ المسح مسموح بصلاحية الأعضاء */
      internal_teams: { Row: InternalTeam; Insert: Record<string, never>; Update: Record<string, never>; Relationships: [] };
      internal_team_members: { Row: InternalTeamMember; Insert: Record<string, never>; Update: Record<string, never>; Relationships: [] };
      /** جدول المشرفين القديم (legacy-retained) — مغلق الصلاحيات بالكامل منذ 0014 لصالح admin_accounts */
      admin_emails: { Row: { email: string }; Insert: { email: string }; Update: { email?: string }; Relationships: [] };
      /** مكتبة الموارد والملفات (هجرة 0035) */
      team_resources: {
        Row: Record<string, unknown>;
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [];
      };
    };
    Views: {
      v_team_analytics: { Row: Record<string, unknown>; Relationships: [] };
    };
    Functions: {
      has_admin_permission: { Args: { p_permission: string }; Returns: boolean };
      set_member_bonus_infinite: { Args: { p_member_id: number; p_enabled: boolean; p_reason: string }; Returns: boolean };
      get_member_bonus_total: { Args: { p_member_id: number; p_device_token: string }; Returns: number };
      get_member_tasks: { Args: { p_member_id: number; p_device_token: string }; Returns: Task[] };
      get_member_bonus_infinite: { Args: { p_member_id: number; p_device_token: string }; Returns: boolean };
      get_admin_access: { Args: never; Returns: AdminAccess };
      get_member_self_profile: { Args: { p_member_id: number; p_device_token: string }; Returns: MemberSelfProfileContext };
      update_member_self_profile: { Args: { p_member_id: number; p_device_token: string; p_patch: MemberSelfProfilePatch }; Returns: MemberSelfProfile };
      /** إعدادات هوية المنصة (عامة للقراءة) — هجرة 0024 */
      get_platform_settings: { Args: never; Returns: Record<string, unknown> };
      /** تحديث جزئي لإعدادات المنصة — مالك النظام فقط */
      update_platform_settings: { Args: { p_patch: Record<string, unknown> }; Returns: Record<string, unknown> };
      is_platform_owner: { Args: never; Returns: boolean };
      /** قوالب رسائل واتساب الأساسية — للمسؤولين بس (هجرة 0027) */
      get_message_templates: { Args: never; Returns: Record<string, unknown> };
      /** تحديث جزئي للقوالب ('' = رجوع للقالب المدمج) — صلاحية واتساب */
      update_message_templates: { Args: { p_patch: Record<string, string> }; Returns: Record<string, unknown> };
      admin_list_accounts: { Args: never; Returns: AdminAccount[] };
      admin_add_account: { Args: { p_email: string }; Returns: AdminAccount };
      admin_update_permissions: { Args: { p_user_id: string; p_permissions: AdminPermissions }; Returns: boolean };
      admin_remove_account: { Args: { p_user_id: string }; Returns: boolean };
      lookup_member_by_email: { Args: { p_email: string; p_device_token?: string | null }; Returns: MemberLookupRow[] };
      logout_member_device: { Args: { p_member_id: number; p_device_token?: string | null }; Returns: boolean };
      submit_task_status: {
        Args: { p_task_id: number; p_member_id: number; p_device_token?: string | null; p_status?: string; p_note?: string; p_submission_url?: string };
        Returns: { task_id: number; member_id: number; status: string };
      };
      update_member_readiness: { Args: { p_member_id: number; p_device_token: string; p_can_go: boolean }; Returns: boolean };
      approve_task_submission: { Args: { p_task_id: number; p_member_id: number; p_bonus?: number }; Returns: ApproveTaskResult };
      revoke_task_approval: { Args: { p_task_id: number; p_member_id: number; p_reason: string }; Returns: RevokeTaskApprovalResult };
      admin_add_member_rating: { Args: { p_member_id: number; p_points: number; p_reason: string; p_author?: string }; Returns: number };
      save_push_subscription: { Args: { p_member_id: number; p_email: string; p_subscription: Record<string, any>; p_device_token?: string | null }; Returns: boolean };
      get_member_announcements: { Args: { p_member_id: number; p_device_token?: string | null }; Returns: MemberAnnouncement[] };
      mark_announcement_viewed: { Args: { p_announcement_id: number; p_member_id: number; p_device_token?: string | null }; Returns: boolean };
      mark_announcement_read: { Args: { p_announcement_id: number; p_member_id: number; p_device_token?: string | null }; Returns: boolean };
      dismiss_announcement: { Args: { p_announcement_id: number; p_member_id: number; p_device_token?: string | null }; Returns: boolean };
      get_announcement_details: { Args: { p_announcement_id: number }; Returns: AnnouncementMemberDetail[] };
      get_announcement_stats: { Args: { p_announcement_id: number }; Returns: AnnouncementStats[] };
      create_member_invite: {
        Args: { p_token: string; p_note?: string | null; p_expires_in_hours?: number };
        Returns: { id: number; note: string; expires_at: string; created_at: string };
      };
      get_member_invite_context: {
        Args: { p_token: string };
        Returns: MemberInviteContextResult;
      };
      submit_member_registration_invite: {
        Args: {
          p_token: string;
          p_payload: Record<string, unknown>;
        };
        Returns: { member_id: number; full_name: string; email: string };
      };
      get_member_evaluations: {
        Args: { p_member_id: number; p_device_token: string };
        Returns: Omit<MemberEvaluation, 'bonus_note_id' | 'created_by'>[];
      };
      admin_save_internal_team: {
        Args: { p_team_id: number | null; p_name: string; p_description: string; p_lead_member_id: number | null; p_member_ids: number[] };
        Returns: number;
      };
      admin_set_member_internal_teams: { Args: { p_member_id: number; p_team_ids: number[] }; Returns: boolean };
      get_member_internal_teams: { Args: { p_member_id: number; p_device_token: string }; Returns: MemberInternalTeam[] };
      mark_member_evaluation_read: {
        Args: { p_evaluation_id: number; p_member_id: number; p_device_token: string };
        Returns: boolean;
      };
      /** سجل حملات واتساب وإعدادات التذكيرات (هجرة 0029) */
      get_whatsapp_campaigns: {
        Args: { p_limit?: number; p_offset?: number };
        Returns: Record<string, unknown>[];
      };
      get_whatsapp_campaign_items: {
        Args: { p_campaign_id: number };
        Returns: Record<string, unknown>[];
      };
      get_reminder_settings: {
        Args: never;
        Returns: Record<string, unknown>;
      };
      update_reminder_settings: {
        Args: { p_patch: Record<string, unknown> };
        Returns: Record<string, unknown>;
      };
      /** دورة مراجعة وتسليم المهام (هجرة 0030) */
      admin_request_task_revision: {
        Args: { p_task_id: number; p_member_id: number; p_feedback: string };
        Returns: Record<string, unknown>;
      };
      get_task_submission_history: {
        Args: { p_task_id: number; p_member_id: number };
        Returns: TaskSubmissionEvent[];
      };
      get_member_task_history: {
        Args: { p_task_id: number; p_member_id: number; p_device_token: string };
        Returns: TaskSubmissionEvent[];
      };
      /** بوابة مسؤول الفريق (هجرة 0031) */
      get_team_lead_overview: {
        Args: { p_member_id: number; p_device_token: string };
        Returns: Record<string, unknown>;
      };
      get_team_lead_submission_history: {
        Args: { p_member_id: number; p_device_token: string; p_team_id: number; p_task_id: number; p_target_member_id: number };
        Returns: TaskSubmissionEvent[];
      };
      team_lead_create_task: {
        Args: {
          p_member_id: number;
          p_device_token: string;
          p_team_id: number;
          p_title: string;
          p_description: string;
          p_has_deadline: boolean;
          p_deadline_date: string | null;
          p_bonus_points: number;
          p_assigned_member_ids: number[] | null;
        };
        Returns: Record<string, unknown>;
      };
      team_lead_delete_task: {
        Args: { p_member_id: number; p_device_token: string; p_team_id: number; p_task_id: number };
        Returns: boolean;
      };
      team_lead_request_task_revision: {
        Args: { p_member_id: number; p_device_token: string; p_team_id: number; p_task_id: number; p_target_member_id: number; p_feedback: string };
        Returns: Record<string, unknown>;
      };
      team_lead_approve_task_submission: {
        Args: { p_member_id: number; p_device_token: string; p_team_id: number; p_task_id: number; p_target_member_id: number; p_bonus: number };
        Returns: Record<string, unknown>;
      };
      team_lead_revoke_task_approval: {
        Args: { p_member_id: number; p_device_token: string; p_team_id: number; p_task_id: number; p_target_member_id: number; p_reason: string };
        Returns: Record<string, unknown>;
      };
      team_lead_add_evaluation: {
        Args: {
          p_member_id: number;
          p_device_token: string;
          p_team_id: number;
          p_target_member_id: number;
          p_title: string;
          p_grade: EvaluationGrade;
          p_points: number;
          p_feedback: string;
        };
        Returns: Record<string, unknown>;
      };
      team_lead_create_announcement: {
        Args: {
          p_member_id: number;
          p_device_token: string;
          p_team_id: number;
          p_title: string;
          p_content: string;
          p_priority: AnnouncementPriority;
          p_target_member_ids: number[] | null;
        };
        Returns: Record<string, unknown>;
      };
      team_lead_nudge_members: {
        Args: {
          p_member_id: number;
          p_device_token: string;
          p_team_id: number;
          p_task_id: number;
          p_target_member_ids: number[];
          p_message: string;
        };
        Returns: Record<string, unknown>;
      };
      get_member_nudges: {
        Args: { p_member_id: number; p_device_token: string };
        Returns: Record<string, unknown>[];
      };
      mark_member_nudge_read: {
        Args: { p_member_id: number; p_device_token: string; p_nudge_id: number };
        Returns: boolean;
      };
      /** سجل التدقيق الإداري غير القابل للتعديل (هجرة 0032) */
      get_admin_audit_logs: {
        Args: {
          p_category?: string | null;
          p_actor_email?: string | null;
          p_actor_role?: string | null;
          p_search?: string | null;
          p_from?: string | null;
          p_to?: string | null;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: Record<string, unknown>;
      };
      /** هجرات V4 (0035 - 0038): الموارد، التصويتات، الإجازات، الأوسمة، الشهادات، الإشعارات الموحّدة، التحليلات وكشف البونص */
      get_member_resources: {
        Args: { p_member_id: number; p_device_token: string };
        Returns: Record<string, unknown>[];
      };
      admin_upsert_resource: {
        Args: {
          p_id?: number | null;
          p_team_id?: number | null;
          p_title: string;
          p_description?: string;
          p_category?: string;
          p_resource_type?: string;
          p_url?: string | null;
          p_storage_path?: string | null;
          p_file_name?: string | null;
          p_mime_type?: string | null;
          p_file_size_bytes?: number | null;
          p_is_pinned?: boolean;
        };
        Returns: Record<string, unknown>;
      };
      admin_delete_resource: {
        Args: { p_id: number };
        Returns: string | null;
      };
      team_lead_upsert_resource: {
        Args: {
          p_lead_member_id: number;
          p_device_token: string;
          p_team_id: number;
          p_id?: number | null;
          p_title: string;
          p_description?: string;
          p_category?: string;
          p_resource_type?: string;
          p_url?: string | null;
          p_storage_path?: string | null;
          p_file_name?: string | null;
          p_mime_type?: string | null;
          p_file_size_bytes?: number | null;
          p_is_pinned?: boolean;
        };
        Returns: Record<string, unknown>;
      };
      team_lead_delete_resource: {
        Args: { p_lead_member_id: number; p_device_token: string; p_team_id: number; p_id: number };
        Returns: string | null;
      };
      get_admin_polls: {
        Args: Record<string, never>;
        Returns: Record<string, unknown>[];
      };
      get_poll_analytics: {
        Args: { p_poll_id: number };
        Returns: Record<string, unknown>;
      };
      admin_create_poll: {
        Args: {
          p_title: string;
          p_description?: string;
          p_options: string[];
          p_allow_multiple?: boolean;
          p_is_anonymous?: boolean;
          p_target_scope?: string;
          p_target_team_ids?: number[];
          p_closes_at?: string | null;
        };
        Returns: number;
      };
      admin_set_poll_status: {
        Args: { p_poll_id: number; p_status: string };
        Returns: undefined;
      };
      admin_delete_poll: {
        Args: { p_poll_id: number };
        Returns: undefined;
      };
      get_member_polls: {
        Args: { p_member_id: number; p_device_token: string };
        Returns: Record<string, unknown>[];
      };
      cast_poll_vote: {
        Args: { p_member_id: number; p_device_token: string; p_poll_id: number; p_option_ids: number[] };
        Returns: Record<string, unknown>;
      };
      team_lead_get_polls: {
        Args: { p_lead_member_id: number; p_device_token: string; p_team_id: number };
        Returns: Record<string, unknown>[];
      };
      team_lead_create_poll: {
        Args: {
          p_lead_member_id: number;
          p_device_token: string;
          p_team_id: number;
          p_title: string;
          p_description?: string;
          p_options: string[];
          p_allow_multiple?: boolean;
          p_is_anonymous?: boolean;
          p_closes_at?: string | null;
        };
        Returns: number;
      };
      team_lead_close_poll: {
        Args: { p_lead_member_id: number; p_device_token: string; p_team_id: number; p_poll_id: number };
        Returns: undefined;
      };
      get_member_leave_requests: {
        Args: { p_member_id: number; p_device_token: string };
        Returns: Record<string, unknown>[];
      };
      submit_leave_request: {
        Args: {
          p_member_id: number;
          p_device_token: string;
          p_leave_type: string;
          p_start_date: string;
          p_end_date: string;
          p_reason: string;
        };
        Returns: Record<string, unknown>;
      };
      cancel_leave_request: {
        Args: { p_member_id: number; p_device_token: string; p_request_id: number };
        Returns: Record<string, unknown>;
      };
      admin_get_leave_requests: {
        Args: { p_status?: string | null };
        Returns: Record<string, unknown>[];
      };
      get_active_leaves: {
        Args: { p_date?: string };
        Returns: Record<string, unknown>[];
      };
      admin_review_leave_request: {
        Args: { p_request_id: number; p_decision: string; p_review_note?: string };
        Returns: Record<string, unknown>;
      };
      team_lead_get_leave_requests: {
        Args: { p_lead_member_id: number; p_device_token: string; p_team_id: number };
        Returns: Record<string, unknown>[];
      };
      team_lead_review_leave_request: {
        Args: {
          p_lead_member_id: number;
          p_device_token: string;
          p_team_id: number;
          p_request_id: number;
          p_decision: string;
          p_review_note?: string;
        };
        Returns: Record<string, unknown>;
      };
      get_member_badges: {
        Args: { p_member_id: number; p_device_token: string };
        Returns: Record<string, unknown>[];
      };
      get_all_member_badges: {
        Args: Record<string, never>;
        Returns: Record<string, unknown>[];
      };
      get_member_certificates: {
        Args: { p_member_id: number; p_device_token: string };
        Returns: Record<string, unknown>[];
      };
      get_admin_certificates: {
        Args: { p_member_id?: number | null; p_limit?: number };
        Returns: Record<string, unknown>[];
      };
      issue_member_certificate: {
        Args: {
          p_member_id: number;
          p_rank_title: string;
          p_period_label: string;
          p_citation: string;
          p_template_theme?: string;
          p_signature_label?: string;
          p_issued_by_name?: string;
        };
        Returns: Record<string, unknown>;
      };
      mark_certificate_whatsapp_sent: {
        Args: { p_certificate_id: number; p_campaign_id?: number | null };
        Returns: undefined;
      };
      verify_certificate_code: {
        Args: { p_code: string };
        Returns: Record<string, unknown>[];
      };
      get_member_notifications: {
        Args: { p_member_id: number; p_device_token: string; p_limit?: number };
        Returns: Record<string, unknown>[];
      };
      mark_member_notifications_read: {
        Args: { p_member_id: number; p_device_token: string; p_keys: string[] };
        Returns: number;
      };
      get_team_analytics: {
        Args: Record<string, never>;
        Returns: Record<string, unknown>[];
      };
      get_member_bonus_statement: {
        Args: {
          p_member_id: number;
          p_device_token?: string | null;
          p_from?: string | null;
          p_to?: string | null;
          p_source_type?: string | null;
        };
        Returns: Record<string, unknown>[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

// ===== أسماء الجداول (مصدر واحد للحقيقة — 13 جدول نشط + جدول إداري محتفظ به تاريخياً) =====
export const TABLES = {
  members: 'members',
  tasks: 'tasks',
  notes: 'notes',
  announcements: 'announcements',
  whatsapp_settings: 'whatsapp_settings',
  member_device_sessions: 'member_device_sessions',
  admin_accounts: 'admin_accounts',
  member_infinite_bonus_events: 'member_infinite_bonus_events',
  member_custom_fields: 'member_custom_fields',
  member_registration_invites: 'member_registration_invites',
  member_evaluations: 'member_evaluations',
  admin_emails: 'admin_emails',
  internal_teams: 'internal_teams',
  internal_team_members: 'internal_team_members',
} as const;
