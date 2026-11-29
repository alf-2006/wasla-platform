import { createClient } from '@supabase/supabase-js';
import { config } from './config.js';

export type AdminRequest = { token: string; email: string; userId: string };

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function requireAdmin(authorization: string | undefined): Promise<AdminRequest> {
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw new HttpError(401, 'لازم تسجّل دخول الإدارة الأول.');
  const client = createClient(config.supabaseUrl, config.supabaseAnonKey, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await client.auth.getUser(token);
  const email = data.user?.email?.toLowerCase();
  const userId = data.user?.id;
  if (error || !email || !userId) throw new HttpError(401, 'جلسة الإدارة مش صالحة. سجّل دخولك تاني.');
  const { data: isAdmin, error: roleError } = await client.rpc('has_admin_permission', { p_permission: 'whatsapp' });
  if (roleError || isAdmin !== true) throw new HttpError(403, 'الحساب ده مش مسموح له يدير ربط واتساب.');
  return { token, email, userId };
}
