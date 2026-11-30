import { z } from 'zod';
import { idSchema } from './domain';
import {
  menuSchema,
  localParts,
  dayAfter,
  fail,
  type Menu,
} from './preorder-domain';

// Trusted deployment configuration, never an HTTP request field. No clock override.
export const acceptanceScheduleSchema = z
  .strictObject({
    kind: z.literal('PRIVATE_ACCEPTANCE'),
    runId: z.uuid(),
    menuId: idSchema,
    monday: z.iso.date(),
    opensAt: z.iso.datetime(),
    closesAt: z.iso.datetime(),
  })
  .refine((s) => {
    const duration = Date.parse(s.closesAt) - Date.parse(s.opensAt);
    return (
      new Date(s.monday + 'T12:00:00Z').getUTCDay() === 1 &&
      duration > 0 &&
      duration <= 2 * 3600000 &&
      new Date(s.closesAt).getUTCMilliseconds() === 0 &&
      localParts(s.opensAt).date >= dayAfter(s.monday, -1) &&
      localParts(s.closesAt).date <= dayAfter(s.monday, 2)
    );
  });
export type AcceptanceSchedule = z.infer<typeof acceptanceScheduleSchema>;
const markerSchema = z.strictObject({
  kind: z.literal('PRIVATE_ACCEPTANCE'),
  runId: z.uuid(),
  weeklyOpensAt: z.iso.datetime(),
  weeklyClosesAt: z.iso.datetime(),
});

export function parsePreorderMenu(
  input: unknown,
  configured?: AcceptanceSchedule,
): Menu {
  if (!input || typeof input !== 'object' || !('acceptance' in input))
    return menuSchema.parse(input);
  if (!configured) return fail('PRIVATE_MENU_CONFIGURATION_REQUIRED');
  const s = acceptanceScheduleSchema.parse(configured);
  const { acceptance, ...raw } = input as Record<string, unknown>;
  const marker = markerSchema.parse(acceptance);
  if (
    raw.menuId !== s.menuId ||
    marker.runId !== s.runId ||
    raw.opensAt !== s.opensAt ||
    raw.closesAt !== s.closesAt ||
    localParts(marker.weeklyOpensAt).date !== s.monday
  )
    return fail('PRIVATE_MENU_SCOPE_MISMATCH');
  // Revalidate every normal Product, pickup and Wednesday-deadline rule.
  const weekly = menuSchema.parse({
    ...raw,
    opensAt: marker.weeklyOpensAt,
    closesAt: marker.weeklyClosesAt,
  });
  return {
    ...weekly,
    opensAt: s.opensAt,
    closesAt: s.closesAt,
    acceptance: marker,
  };
}

export function acceptanceMenu(
  weekly: Menu,
  configured?: AcceptanceSchedule,
): Menu {
  const normal = menuSchema.parse(weekly);
  if (!configured) return normal;
  const s = acceptanceScheduleSchema.parse(configured);
  return parsePreorderMenu(
    {
      ...normal,
      opensAt: s.opensAt,
      closesAt: s.closesAt,
      acceptance: {
        kind: s.kind,
        runId: s.runId,
        weeklyOpensAt: normal.opensAt,
        weeklyClosesAt: normal.closesAt,
      },
    },
    s,
  );
}
