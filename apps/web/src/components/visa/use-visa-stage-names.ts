import { type VisaStage } from '@aos/shared';
import { useSuspenseQuery } from '@tanstack/react-query';
import { visaStagesQueryOptions } from '@/lib/visa-api';

/**
 * Stage names from the destination pack. There is no list of our own: the
 * route loaders wait for the pack's names, so they are always here.
 */
export function useVisaStageNames(): Record<VisaStage, string> {
  return useSuspenseQuery({
    ...visaStagesQueryOptions('AU'),
    // The API answers with every code in VISA_STAGES (it fails rather than leave one out, and
    // the schema parsed each code), so the entries cover the whole record.
    select: (stages) =>
      Object.fromEntries(stages.stages.map((stage) => [stage.code, stage.name])) as Record<
        VisaStage,
        string
      >,
  }).data;
}
