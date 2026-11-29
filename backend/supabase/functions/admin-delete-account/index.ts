import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.117.2';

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

const reply = (body: unknown, status: number, origin: string) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Access-Control-Allow-Origin': origin || configuredAppUrl, 'Content-Type': 'application/json' },
});

serve(async (req) => {
  const origin = req.headers.get('Origin') ?? '';
  if (origin && !allowedOrigins.has(origin)) return new Response('Forbidden', { status: 403 });
  if (!origin && !configuredAppUrl) return missingAppUrlResponse();
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: { ...corsHeaders, 'Access-Control-Allow-Origin': origin || configuredAppUrl } });
  }
  if (req.method !== 'POST') return reply({ code: 'METHOD_NOT_ALLOWED', message: 'الطريقة غير مدعومة.' }, 405, origin);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return reply({ code: 'UNAUTHORIZED', message: 'يلزم تسجيل دخول المالك.' }, 401, origin);

  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!url || !anonKey || !serviceKey) {
    return reply({ code: 'SERVER_CONFIG', message: 'إعداد حذف الحسابات غير مكتمل على الخادم.' }, 503, origin);
  }

  // 1. Authenticate caller identity
  const ownerClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
  const { data: userData, error: authError } = await ownerClient.auth.getUser();
  if (authError || !userData.user) return reply({ code: 'UNAUTHORIZED', message: 'جلسة الإدارة غير صالحة.' }, 401, origin);

  // 2. Authorize caller as dynamic owner via serviceClient
  const serviceClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: callerAccount, error: callerError } = await serviceClient
    .from('admin_accounts')
    .select('role')
    .eq('user_id', userData.user.id)
    .maybeSingle();

  if (callerError || callerAccount?.role !== 'owner') {
    return reply({ code: 'OWNER_ONLY', message: 'حذف الحسابات متاح لمالك النظام فقط.' }, 403, origin);
  }

  // 3. Validate target user_id format
  const payload = await req.json().catch(() => null) as { user_id?: unknown } | null;
  const userId = typeof payload?.user_id === 'string' ? payload.user_id.trim() : '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
    return reply({ code: 'INVALID_ID', message: 'معرّف الحساب مش صحيح.' }, 400, origin);
  }

  // 4. Validate target account in admin_accounts
  const { data: targetAccount, error: targetError } = await serviceClient
    .from('admin_accounts')
    .select('role')
    .eq('user_id', userId)
    .maybeSingle();

  if (targetError) {
    return reply({ code: 'ADMIN_LIST_FAILED', message: 'معرفناش نتحقق من حسابات الإدارة.' }, 500, origin);
  }
  if (!targetAccount) {
    return reply({ code: 'ADMIN_NOT_FOUND', message: 'حساب المشرف ده مش موجود.' }, 404, origin);
  }
  if (targetAccount.role === 'owner') {
    return reply({ code: 'OWNER_IMMUTABLE', message: 'مينفعش حذف مالك النظام.' }, 403, origin);
  }
  if (targetAccount.role !== 'admin') {
    return reply({ code: 'INVALID_TARGET', message: 'يمكن حذف المشرفين فقط.' }, 400, origin);
  }

  // 5. Cascade delete auth user
  const { error: deleteError } = await serviceClient.auth.admin.deleteUser(userId, false);
  if (deleteError) {
    return reply({ code: 'ADMIN_DELETE_FAILED', message: 'معرفناش نحذف حساب الدخول. مفيش تغيير اتعمل على الحساب.' }, 502, origin);
  }

  return reply({ deleted: true }, 200, origin);
});
