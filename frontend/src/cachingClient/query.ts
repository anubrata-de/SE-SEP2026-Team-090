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
      // The cache holds the new data now, but components hear of it a tick later. Wait for that, so a
      // page that onSuccess navigates to renders with the new user and its guards don't send it back.
      await new Promise<void>((resolve) => notifyManager.schedule(resolve));
      const message = typeof options.success === 'function' ? options.success(data, vars) : options.success;
      if (message) toast.success(message);
      options.onSuccess?.(data, vars);
    },
    onError: (error) => {
      if (options.toastError !== false) toast.error(errorMessage(error));
    },
  });
}
