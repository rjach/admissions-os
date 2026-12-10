import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import { useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api-client';
import { inSentence } from '@/lib/labels';
import { failureSentence } from '@/lib/restricted-errors';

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
  explainRefusal,
  askFor,
}: {
  nextStages: readonly Stage[];
  labels: Record<Stage, string>;
  change: (stage: Stage) => Promise<unknown>;
  onChanged: () => Promise<unknown>;
  /** Stages that need a confirmation, with the sentence that says what happens. */
  confirm?: Partial<Record<Stage, string>>;
  /**
   * Explains a move the API refused because a step is not done, such as a
   * signed agreement. Returns null for any other failure.
   */
  explainRefusal?: (error: unknown) => ReactNode;
  /**
   * For moves that record something, such as a decision date: returns true
   * when it took the choice (and opened its own form), so the menu does not move.
   */
  askFor?: (stage: Stage) => boolean;
}) {
  const [confirming, setConfirming] = useState<Stage | null>(null);
  const [refusal, setRefusal] = useState<ReactNode>(null);
  const move = useMutation({
    mutationFn: change,
    onSuccess: async (_, stage) => {
      toast.success(`Moved to ${inSentence(labels[stage])}`);
      setConfirming(null);
      await onChanged();
    },
    onError: (error) => {
      const explanation = explainRefusal?.(error) ?? null;
      if (explanation) {
        setConfirming(null);
        setRefusal(explanation);
        return;
      }
      if (error instanceof ApiError && error.code === 'conflict') void onChanged();
      if (confirming) return;
      toast.error(failureMessage(error));
    },
  });

  if (nextStages.length === 0) return null;

  function choose(stage: Stage) {
    if (askFor?.(stage)) return;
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
          title={`Move to ${inSentence(labels[confirming])}?`}
          description={confirm[confirming] ?? ''}
          confirmLabel={`Move to ${inSentence(labels[confirming])}`}
          pendingLabel="Moving"
          tone="destructive"
          pending={move.isPending}
          onConfirm={() => move.mutate(confirming)}
        >
          {move.isError ? <FormMessage>{failureMessage(move.error)}</FormMessage> : null}
        </ConfirmDialog>
      ) : null}
      <Dialog open={refusal !== null} onOpenChange={(open) => !open && setRefusal(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>This move needs a step first</DialogTitle>
            <DialogDescription>
              The stage did not change. A named person must complete each step below.
            </DialogDescription>
          </DialogHeader>
          {refusal}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRefusal(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
  return failureSentence(error, 'Could not change the stage. Try again.');
}
