import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, errorMessage } from '@/api';
import type { AiInput, AiOutput, AiTask } from '@/types';

/** Whether AI help is set up. AI buttons hide while it's off or still loading. */
export function useAiEnabled(): boolean {
  const status = useQuery({ queryKey: ['ai-status'], queryFn: () => api.getAiStatus(), staleTime: 60_000, retry: false });
  return status.data?.enabled === true;
}

/** Runs one AI task; shows a toast if it fails. Nothing on the page changes until the person uses the draft. */
export function useAiTask<K extends AiTask>(task: K, onResult: (output: AiOutput<K>) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: AiInput<K>) => api.runAi(task, input),
    onSuccess: (output) => {
      onResult(output);
      void client.invalidateQueries({ queryKey: ['ai-status'] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}
