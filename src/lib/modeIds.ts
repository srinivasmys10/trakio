// The modes a profile can save as its default. Kept free of imports so pure
// modules and tests can use it without loading the Supabase client.
export const MODE_IDS = [
  'arcade', 'paper', 'atlas', 'blueprint', 'kinetic',
  'camp', 'score', 'matchday', 'tminus',
  'cadence', 'allotment', 'loom', 'microclimate',
  'gauge', 'fieldlab', 'relay', 'longgame',
] as const
export type ModeId = (typeof MODE_IDS)[number]

export function isModeId(value: unknown): value is ModeId {
  return typeof value === 'string' && (MODE_IDS as readonly string[]).includes(value)
}
