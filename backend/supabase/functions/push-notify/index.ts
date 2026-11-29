import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import webpush from "npm:web-push@3.6.7";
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
const response = (body: unknown, status = 200, origin = '') => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Access-Control-Allow-Origin': origin || configuredAppUrl, 'Content-Type': 'application/json' },
});

// الأيقونة الافتراضية لو العميل مبعتش أيقونة (الواجهة بتبعت لوجو المنصة من الإعدادات)
const DEFAULT_PUSH_ICON = '/icons/icon-192.png';

// إعداد VAPID — VAPID_SUBJECT لازم يكون mailto: أو https: خاص بالجهة اللي بتشغّل المنصة
const vapidSubject = (Deno.env.get('VAPID_SUBJECT') ?? '').trim();
webpush.setVapidDetails(
  /^(mailto:|https:\/\/)/.test(vapidSubject) ? vapidSubject : 'mailto:admin@example.com',
  Deno.env.get('VAPID_PUBLIC_KEY') ?? '',
  Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
);

serve(async (req) => {
  const origin = req.headers.get('Origin') ?? '';
  const reply = (body: unknown, status = 200) => response(body, status, origin);

  if (origin && !allowedOrigins.has(origin)) return new Response('Forbidden', { status: 403 });
  if (!origin && !configuredAppUrl) return missingAppUrlResponse();
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: { ...corsHeaders, 'Access-Control-Allow-Origin': origin || configuredAppUrl } });
  }

  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  
  try {
    const reminderSecret = (Deno.env.get('REMINDER_CRON_SECRET') ?? '').trim();
    const providedSecret = (req.headers.get('x-reminder-secret') ?? '').trim();
    const isCronAuthorized = Boolean(
      reminderSecret.length >= 16 &&
      providedSecret.length === reminderSecret.length &&
      (() => {
        let diff = 0;
        for (let i = 0; i < reminderSecret.length; i++) {
          diff |= reminderSecret.charCodeAt(i) ^ providedSecret.charCodeAt(i);
        }
        return diff === 0;
      })(),
    );

    if (!isCronAuthorized) {
      const authorization = req.headers.get('Authorization');
      if (!authorization) return reply({ error: 'مطلوب توثيق.' }, 401);

      // التحقق من صلاحيات الإدارة التي تستدعي الرابط
      const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', { global: { headers: { Authorization: authorization } } });
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) return reply({ error: 'الجلسة غير صالحة.' }, 401);

      // صلاحية الإرسال مرتبطة بصلاحية الإدارة المركزية (إعلانات أو مهام أو واتساب)
      const [annPerm, taskPerm, waPerm] = await Promise.all([
        supabase.rpc('has_admin_permission', { p_permission: 'announcements' }),
        supabase.rpc('has_admin_permission', { p_permission: 'tasks' }),
        supabase.rpc('has_admin_permission', { p_permission: 'whatsapp' }),
      ]);
      const allowed = annPerm.data === true || taskPerm.data === true || waPerm.data === true;
      if (!allowed) {
        return reply({ error: 'غير مخول بإرسال الإشعارات.' }, 403);
      }
    }
    
    const { title, body, icon, url, memberIds } = await req.json();
    if (typeof title !== 'string' || !title.trim() || title.length > 120 ||
        typeof body !== 'string' || !body.trim() || body.length > 500 ||
        !Array.isArray(memberIds)) {
      return reply({ error: 'بيانات الإشعار غير مكتملة.' }, 400);
    }

    const validIds = [...new Set(
      memberIds.filter((id) => Number.isInteger(id) && id > 0 && id <= 2147483647)
    )];
    if (validIds.length === 0 || validIds.length > 50 || validIds.length !== memberIds.length) {
      return reply({ error: 'قائمة الأعضاء غير صالحة (1-50 بلا تكرار).' }, 400);
    }

    const safeIcon = typeof icon === 'string' && icon !== ''
      ? icon.slice(0, 2048)
      : DEFAULT_PUSH_ICON;
    if (!/^https:\/\/[^/]+/.test(safeIcon) && !safeIcon.startsWith('/')) {
      return reply({ error: 'أيقونة الإشعار غير صالحة.' }, 400);
    }
    const safeUrl = typeof url === 'string' && url !== '' ? url.slice(0, 2048) : '/portal';
    if (!safeUrl.startsWith('/') && !/^https:\/\/[^/]+/.test(safeUrl)) {
      return reply({ error: 'رابط الإشعار غير صالح.' }, 400);
    }
    
    // جلب اشتراكات الأعضاء من الجدول المعزول member_push_subscriptions مع fallback متوافق
    const serviceClient = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');

    type PushTarget = { memberId: number; endpoint: string; subscription: Record<string, unknown>; fromNormalizedTable: boolean };
    const targetsByEndpoint = new Map<string, PushTarget>();

    const { data: normSubs, error: normErr } = await serviceClient
      .from('member_push_subscriptions')
      .select('member_id, endpoint, raw_subscription')
      .in('member_id', validIds);

    if (!normErr && Array.isArray(normSubs)) {
      for (const row of normSubs) {
        if (row.endpoint && row.raw_subscription) {
          targetsByEndpoint.set(String(row.endpoint), {
            memberId: Number(row.member_id),
            endpoint: String(row.endpoint),
            subscription: row.raw_subscription as Record<string, unknown>,
            fromNormalizedTable: true,
          });
        }
      }
    }

    // Fallback آمن لأي اشتراكات قديمة قبل الترحيل الكامل
    const { data: legacyMembers, error: membersError } = await serviceClient
      .from('members')
      .select('id, push_subscription')
      .in('id', validIds)
      .not('push_subscription', 'is', 'null');

    if (normErr && (membersError || !legacyMembers)) {
      return reply({ error: 'خطأ في جلب الاشتراكات.' }, 500);
    }

    if (Array.isArray(legacyMembers)) {
      for (const member of legacyMembers) {
        const sub = member.push_subscription as Record<string, unknown> | null;
        const ep = typeof sub?.endpoint === 'string' ? sub.endpoint : '';
        if (ep && !targetsByEndpoint.has(ep)) {
          targetsByEndpoint.set(ep, {
            memberId: Number(member.id),
            endpoint: ep,
            subscription: sub as Record<string, unknown>,
            fromNormalizedTable: false,
          });
        }
      }
    }

    const targets = Array.from(targetsByEndpoint.values());
    if (targets.length === 0) return reply({ sent: 0, failed: 0, message: 'لا يوجد أعضاء لديهم تطبيق منزّل واشتراكات مفعّلة.' });

    const payload = JSON.stringify({
      title: title.trim().slice(0, 120),
      body: body.trim().slice(0, 500),
      icon: safeIcon,
      url: safeUrl,
    });

    let sent = 0;
    let failed = 0;

    for (const target of targets) {
      try {
        await webpush.sendNotification(target.subscription, payload);
        sent++;
      } catch (err: unknown) {
        failed++;
        console.error(`فشل إرسال إشعار للعضو ${target.memberId}:`, err);
        const statusCode = (err as { statusCode?: number }).statusCode;
        if (statusCode === 410 || statusCode === 404) {
          if (target.fromNormalizedTable) {
            await serviceClient.from('member_push_subscriptions').delete().eq('endpoint', target.endpoint);
          }
          await serviceClient.from('members').update({ push_subscription: null }).eq('id', target.memberId);
        }
      }
    }

    return reply({ sent, failed });
    
  } catch (err: unknown) {
    console.error('Push Notification Error:', err);
    return reply({ error: 'حدث خطأ غير متوقع.' }, 500);
  }
});
