import { MutationCache, QueryCache, QueryClient, notifyManager, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errorMessage, isApiError } from '@/api';

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      // A 401 anywhere means the session ended: drop the cached user so guards redirect.
      if (isApiError(error) && error.status === 401 && query.queryKey[0] !== 'me') {
        queryClient.setQueryData(['me'], null);
      }
    },
  }),
  mutationCache: new MutationCache({
    onError: (error) => {
      if (isApiError(error) && error.status === 401) queryClient.setQueryData(['me'], null);
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      refetchOnWindowFocus: false,
      retry: (count, error) => !isApiError(error) && count < 2,
    },
  },
});

/**
 * Resolves once components have heard of the latest cache changes. TanStack Query tells them a tick after
 * the cache changes, so a page navigated to any sooner renders with the old user and its guards send it back.
 */
export function cacheChangesSeen(): Promise<void> {
  return new Promise((resolve) => notifyManager.schedule(resolve));
}

interface ActionOptions<TData, TVars> {
  /** Toast shown on success. */
  success?: string | ((data: TData, vars: TVars) => string);
  onSuccess?: (data: TData, vars: TVars) => void;
  /** Show the error as a toast (default true). Forms that show errors inline turn this off. */
  toastError?: boolean;
}

/**
 * A mutation that toasts its result and refreshes every query, so counts in
 * the header, dashboards and lists never disagree after an action.
 */
export function useAction<TVars = void, TData = unknown>(
  fn: (vars: TVars) => Promise<TData>,
  options: ActionOptions<TData, TVars> = {},
) {
  const client = useQueryClient();
  return useMutation<TData, Error, TVars>({
    mutationFn: fn,
    onSuccess: async (data, vars) => {
      await client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
      await client.invalidateQueries({ queryKey: ['me'] });
      await cacheChangesSeen(); // so a page onSuccess navigates to sees the new user
      const message = typeof options.success === 'function' ? options.success(data, vars) : options.success;
      if (message) toast.success(message);
      options.onSuccess?.(data, vars);
    },
    onError: (error) => {
      if (options.toastError !== false) toast.error(errorMessage(error));
    },
  });
}
