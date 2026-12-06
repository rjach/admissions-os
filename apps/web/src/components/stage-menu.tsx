import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  FormMessage,
  toast,
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { ApiError } from '@/lib/api-client';

/**
 * Moves a record to another stage. Offers only the stages the API says this
 * person may choose (`nextStages`), so a refused move is never on screen.
 * Stages listed in `confirm` ask first, naming what the move means.
 */
export function StageMenu<Stage extends string>({
  nextStages,
  labels,
  change,
  onChanged,
  confirm = {},
}: {
  nextStages: readonly Stage[];
  labels: Record<Stage, string>;
  change: (stage: Stage) => Promise<unknown>;
  onChanged: () => Promise<unknown>;
  /** Stages that need a confirmation, with the sentence that says what happens. */
  confirm?: Partial<Record<Stage, string>>;
}) {
  const [confirming, setConfirming] = useState<Stage | null>(null);
  const move = useMutation({
    mutationFn: change,
    onSuccess: async (_, stage) => {
      toast.success(`Moved to ${labels[stage].toLowerCase()}`);
      setConfirming(null);
      await onChanged();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'conflict') void onChanged();
      if (confirming) return;
      toast.error(failureMessage(error));
    },
  });

  if (nextStages.length === 0) return null;

  function choose(stage: Stage) {
    if (confirm[stage]) {
      move.reset();
      setConfirming(stage);
      return;
    }
    move.mutate(stage);
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" pending={move.isPending && !confirming}>
            {move.isPending && !confirming ? 'Moving' : 'Move to'}
            <ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Move to stage</DropdownMenuLabel>
          {nextStages.map((stage) => (
            <DropdownMenuItem key={stage} onSelect={() => choose(stage)}>
              <ArrowRight aria-hidden="true" />
              {labels[stage]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {confirming ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setConfirming(null)}
          title={`Move to ${labels[confirming].toLowerCase()}?`}
          description={confirm[confirming] ?? ''}
          confirmLabel={`Move to ${labels[confirming].toLowerCase()}`}
          pendingLabel="Moving"
          tone="destructive"
          pending={move.isPending}
          onConfirm={() => move.mutate(confirming)}
        >
          {move.isError ? <FormMessage>{failureMessage(move.error)}</FormMessage> : null}
        </ConfirmDialog>
      ) : null}
    </>
  );
}

function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'The stage changed while you were looking. The record has been refreshed; choose again.';
  }
  if (error instanceof ApiError && error.code === 'forbidden') {
    return 'Your role cannot make this move.';
  }
  return 'Could not change the stage. Try again.';
}
