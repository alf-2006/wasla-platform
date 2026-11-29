import { supabase } from '../supabase/client';
import { useAuthStore } from '../../store/auth';
import { broadcastLogout, purgeSensitiveClientStorage } from './clientStorage';

/** خروج الإدارة: Supabase + store + كاش الاستعلامات + التخزين المحلي */
export async function signOutAdmin(): Promise<void> {
  try {
    await supabase.auth.signOut();
  } catch {
    // حتى لو فشل نداء الشبكة، نمسح الحالة المحلية
  }
  useAuthStore.getState().clear();
  try {
    const { queryClient } = await import('../queryClient');
    queryClient.clear();
  } catch {
    // ignore
  }
  purgeSensitiveClientStorage();
  broadcastLogout('admin');
}
