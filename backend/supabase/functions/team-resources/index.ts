import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.117.2";

const configuredAppUrl = Deno.env.get('WASLA_APP_URL')?.trim().replace(/\/+$/, '') ?? '';
const configuredAllowedOrigins = (Deno.env.get('WASLA_ALLOWED_ORIGINS') ?? '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);
const allowedOrigins = new Set([
  ...configuredAllowedOrigins,
  configuredAppUrl,
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
].filter(Boolean));

const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const missingAppUrlResponse = () => new Response(JSON.stringify({ code: 'SERVER_CONFIG', message: 'WASLA_APP_URL is not configured' }), {
  status: 503,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

const MAX_BYTES = 15 * 1024 * 1024; // 15 MB
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/zip',
  'application/x-zip-compressed',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const replyJson = (body: unknown, status = 200, origin = '') =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Access-Control-Allow-Origin': origin || configuredAppUrl,
      'Content-Type': 'application/json',
    },
  });

function sanitizeFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? 'file';
  // مسار التخزين لازم يكون ASCII فقط (CHECK على team_resources.storage_path)،
  // والاسم الأصلي بالعربي بيتحفظ في عمود file_name منفصل.
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._-]+/, '');
  return (cleaned || 'resource').slice(0, 120);
}

serve(async (req) => {
  const origin = req.headers.get('Origin') ?? '';
  const reply = (body: unknown, status = 200) => replyJson(body, status, origin);

  if (origin && !allowedOrigins.has(origin)) {
    return new Response('Forbidden', { status: 403 });
  }
  if (!origin && !configuredAppUrl) return missingAppUrlResponse();
  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      headers: { ...corsHeaders, 'Access-Control-Allow-Origin': origin || configuredAppUrl },
    });
  }
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!supabaseUrl || !serviceRoleKey) {
      return reply({ error: 'Server storage configuration missing.' }, 500);
    }

    const serviceClient = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    const body = await req.json();
    const action = typeof body?.action === 'string' ? body.action : '';

    // Helper: check if caller holds an authenticated admin JWT with required permissions
    const checkAdminPermission = async (perms: string[]): Promise<boolean> => {
      const authorization = req.headers.get('Authorization');
      if (!authorization) return false;
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authorization } },
      });
      const { data: { user }, error } = await userClient.auth.getUser();
      if (error || !user) return false;
      const checks = await Promise.all(
        perms.map((p) => userClient.rpc('has_admin_permission', { p_permission: p })),
      );
      return checks.some((c) => c.data === true);
    };

    if (action === 'download') {
      const resourceId = Number(body.resourceId);
      if (!Number.isInteger(resourceId) || resourceId <= 0) {
        return reply({ error: 'معرّف المورد غير صالح.' }, 400);
      }

      let storagePath = '';
      let fileName = 'resource';

      const isAdmin = await checkAdminPermission(['announcements', 'tasks', 'members', 'dashboard']);
      if (isAdmin) {
        const { data: resRow, error: resErr } = await serviceClient
          .from('team_resources')
          .select('storage_path, file_name, resource_type')
          .eq('id', resourceId)
          .single();
        if (resErr || !resRow || resRow.resource_type !== 'file' || !resRow.storage_path) {
          return reply({ error: 'الملف غير موجود.' }, 404);
        }
        storagePath = String(resRow.storage_path);
        fileName = String(resRow.file_name || 'resource');
      } else {
        const memberId = Number(body.memberId);
        const deviceToken = typeof body.deviceToken === 'string' ? body.deviceToken : '';
        if (!Number.isInteger(memberId) || memberId <= 0 || !deviceToken) {
          return reply({ error: 'مطلوب توثيق للتحميل.' }, 401);
        }
        const { data: authRows, error: authErr } = await serviceClient.rpc(
          'authorize_member_resource_download',
          { p_resource_id: resourceId, p_member_id: memberId, p_device_token: deviceToken },
        );
        if (authErr || !Array.isArray(authRows) || authRows.length === 0) {
          return reply({ error: authErr?.message || 'غير مصرح بتحميل هذا الملف.' }, 403);
        }
        storagePath = String(authRows[0].storage_path);
        fileName = String(authRows[0].file_name || 'resource');
      }

      const { data: signed, error: signErr } = await serviceClient.storage
        .from('team-resources')
        .createSignedUrl(storagePath, 300, { download: fileName });

      if (signErr || !signed?.signedUrl) {
        return reply({ error: 'تعذر تجهيز رابط التحميل المؤقت.' }, 500);
      }

      return reply({ signedUrl: signed.signedUrl, fileName, expiresIn: 300 });
    }

    if (action === 'sign-upload') {
      const rawFileName = typeof body.fileName === 'string' ? body.fileName : '';
      const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
      const fileSizeBytes = Number(body.fileSizeBytes);
      const teamId = body.teamId == null ? null : Number(body.teamId);

      if (!rawFileName.trim()) return reply({ error: 'اسم الملف مطلوب.' }, 400);
      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        return reply({ error: 'نوع الملف غير مدعوم. المسموح: PDF، صور، مستندات Office، نصوص، ZIP.' }, 400);
      }
      if (!Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0 || fileSizeBytes > MAX_BYTES) {
        return reply({ error: 'حجم الملف يجب أن يكون أقل من 15 ميجابايت.' }, 400);
      }

      const isAdmin = await checkAdminPermission(['announcements', 'tasks', 'members']);
      if (!isAdmin) {
        const leadMemberId = Number(body.leadMemberId);
        const deviceToken = typeof body.deviceToken === 'string' ? body.deviceToken : '';
        if (!Number.isInteger(leadMemberId) || leadMemberId <= 0 || !deviceToken || !Number.isInteger(teamId) || (teamId ?? 0) <= 0) {
          return reply({ error: 'غير مصرح برفع ملفات.' }, 403);
        }
        const { error: leadErr } = await serviceClient.rpc('authorize_team_lead_resource_upload', {
          p_lead_member_id: leadMemberId,
          p_device_token: deviceToken,
          p_team_id: teamId,
        });
        if (leadErr) {
          return reply({ error: leadErr.message || 'صلاحية الرفع متاحة لمسؤول الفريق فقط.' }, 403);
        }
      }

      const folder = teamId && Number.isInteger(teamId) ? `team-${teamId}` : 'global';
      const safeName = sanitizeFileName(rawFileName);
      const storagePath = `${folder}/${crypto.randomUUID()}-${safeName}`;

      const { data: uploadData, error: uploadErr } = await serviceClient.storage
        .from('team-resources')
        .createSignedUploadUrl(storagePath);

      if (uploadErr || !uploadData?.signedUrl || !uploadData?.token) {
        return reply({ error: 'تعذر تجهيز رابط الرفع الآمن.' }, 500);
      }

      return reply({
        storagePath,
        signedUrl: uploadData.signedUrl,
        token: uploadData.token,
      });
    }

    return reply({ error: 'إجراء غير مدعوم.' }, 400);
  } catch (err) {
    return reply({ error: err instanceof Error ? err.message : 'خطأ غير متوقع.' }, 500);
  }
});
