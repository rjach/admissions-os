import { type ApplicationStage } from '@aos/shared';
import { useQuery } from '@tanstack/react-query';
import { APPLICATION_STAGE_LABELS } from '@/lib/application-labels';
import { applicationStagesQueryOptions } from '@/lib/applications-api';

/**
 * Stage names from the destination pack, with our own names until the pack
 * has loaded or when it does not name a stage.
 */
export function useApplicationStageNames(): Record<ApplicationStage, string> {
  const stages = useQuery(applicationStagesQueryOptions('AU'));
  const names = { ...APPLICATION_STAGE_LABELS };
  for (const stage of stages.data?.stages ?? []) names[stage.code] = stage.name;
  return names;
}
