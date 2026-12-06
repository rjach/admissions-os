import type { Checklist } from '@aos/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FormMessage,
  Select,
  toast,
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { addChecklistItem } from '@/lib/documents-actions';
import { documentFailureMessage } from '@/lib/document-errors';
import { documentTypeName } from '@/lib/document-type-names';

type ChecklistContent = NonNullable<Checklist['checklist']>;

/**
 * The documents a person may add to this checklist by name: ones the packs
 * left undecided for missing facts, and ones an earlier build set aside. Both
 * come from the student's corridor packs, so the API accepts them.
 */
export function addableDocuments(checklist: ChecklistContent): { value: string; label: string }[] {
  const onChecklist = new Set(
    checklist.items.filter((item) => item.inCurrentChecklist).map((item) => item.documentType),
  );
  const candidates = [
    ...checklist.undetermined.map((rule) => ({
      value: rule.documentType,
      label: documentTypeName(rule.documentType, rule.nameEn),
    })),
    ...checklist.items
      .filter((item) => !item.inCurrentChecklist)
      .map((item) => ({ value: item.documentType, label: item.nameEn })),
  ];
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    if (onChecklist.has(candidate.value) || seen.has(candidate.value)) return false;
    seen.add(candidate.value);
    return true;
  });
}

/** Asks for one more document the packs did not require for this student. */
export function AddItemDialog({
  studentId,
  options,
  onClose,
  onChanged,
}: {
  studentId: string;
  options: { value: string; label: string }[];
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const [documentType, setDocumentType] = useState('');
  const [error, setError] = useState<string | undefined>();
  const add = useMutation({
    mutationFn: (type: string) => addChecklistItem(studentId, type),
    onSuccess: async () => {
      toast.success('Document added to the checklist');
      await onChanged();
      onClose();
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!documentType) {
      setError('Choose a document.');
      return;
    }
    setError(undefined);
    add.mutate(documentType);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !add.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Add a document</DialogTitle>
            <DialogDescription>
              Ask for a document the checklist does not require yet, such as one that depends on a
              fact not recorded.
            </DialogDescription>
          </DialogHeader>
          <Field label="Document" error={error}>
            <Select
              value={documentType}
              onChange={setDocumentType}
              options={options}
              placeholder="Choose a document"
            />
          </Field>
          {add.isError ? (
            <FormMessage>
              {documentFailureMessage(add.error, 'Could not add the document. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={add.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={add.isPending}>
              {add.isPending ? 'Adding' : 'Add document'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
