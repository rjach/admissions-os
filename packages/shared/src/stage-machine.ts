import type { Role } from './permissions';

/**
 * A table of allowed stage changes and who may make each one. Stage changes
 * go through a table like this and nowhere else (`docs/04-data-model.md`,
 * "State machines"). The API decides; the web app reads the same table to
 * offer only the moves a person can make.
 */
export type StageMachine<TStage extends string> = Readonly<
  Record<TStage, readonly { to: TStage; roles: readonly Role[] }[]>
>;

/**
 * The stages a role may move a record to from its current stage.
 *
 * @param machine - The transition table
 * @param from - The current stage
 * @param role - The actor's role
 * @returns The allowed next stages, in table order
 */
export function nextStages<TStage extends string>(
  machine: StageMachine<TStage>,
  from: TStage,
  role: Role,
): TStage[] {
  return machine[from]
    .filter((transition) => transition.roles.includes(role))
    .map((transition) => transition.to);
}

/**
 * Whether a role may move a record from one stage to another. Deny by default.
 *
 * @returns true only when the table lists the move for the role
 */
export function canMoveStage<TStage extends string>(
  machine: StageMachine<TStage>,
  from: TStage,
  to: TStage,
  role: Role,
): boolean {
  return nextStages(machine, from, role).includes(to);
}
