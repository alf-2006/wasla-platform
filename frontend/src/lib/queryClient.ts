// عميل TanStack Query المشترك — مستخرج من main.tsx عشان تسجيل الخروج
// يقدر يمسح الكاش بالكامل (queryClient.clear) بدل ما يفضل في الذاكرة.
import { QueryClient, QueryCache, MutationCache } from '@tanstack/react-query';
import { handleMemberSessionExpiration, isMemberDeviceSessionError } from '../store/auth';

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error) => {
      if (isMemberDeviceSessionError(error)) {
        handleMemberSessionExpiration();
      }
    },
  }),
  mutationCache: new MutationCache({
    onError: (error) => {
      if (isMemberDeviceSessionError(error)) {
        handleMemberSessionExpiration();
      }
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: true,
      retry: (failureCount, error) => {
        if (isMemberDeviceSessionError(error)) {
          return false;
        }
        return failureCount < 1;
      },
    },
  },
});
