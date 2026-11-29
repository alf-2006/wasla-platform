import { useQuery } from '@tanstack/react-query';
import { translate } from '../../i18n';
import { bridgeSupportsTemplates, getWhatsAppStatus, type WhatsAppStatus } from './api';

export interface WhatsAppReadiness {
  status: WhatsAppStatus | undefined;
  loading: boolean;
  error: string | null;
  /** متوصل فعلًا أو في وضع المحاكاة — يعني الإرسال هيتنفذ */
  ready: boolean;
  simulated: boolean;
  /** الخدمة شغالة بنسخة قديمة مش بتدعم القوالب */
  outdated: boolean;
  refetch: () => void;
}

/** حالة خدمة واتساب لنوافذ الإرسال (نفس مفتاح الكاش بتاع صفحة واتساب) */
export function useWhatsAppReadiness(enabled: boolean): WhatsAppReadiness {
  const query = useQuery({
    queryKey: ['whatsapp-status'],
    queryFn: getWhatsAppStatus,
    enabled,
    retry: false,
    staleTime: 15_000,
  });
  const status = query.data;
  const simulated = status?.isMock === true || status?.dryRun === true;
  return {
    status,
    loading: enabled && query.isLoading,
    error: query.isError ? (query.error instanceof Error ? query.error.message : translate('مش قادرين نوصل لخدمة واتساب.')) : null,
    ready: Boolean(status?.enabled && (status.connected || simulated)),
    simulated,
    outdated: bridgeSupportsTemplates(status) === false,
    refetch: () => { void query.refetch(); },
  };
}
