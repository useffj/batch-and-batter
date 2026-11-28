import { z } from 'zod';
import { idSchema } from './domain';
const line = z.strictObject({
  productId: idSchema,
  priceCents: z.number().int().min(50).max(99999999),
});
const pickup = z
  .strictObject({
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  })
  .refine((p) => p.startTime < p.endTime);
export const preorderDraftSchema = z
  .strictObject({
    menuId: idSchema,
    revision: z.number().int().min(1),
    state: z.enum(['DRAFT', 'PUBLISHED']),
    monday: z.iso.date(),
    openingTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    lines: z.array(line).max(5),
    friday: pickup,
    saturday: pickup,
    location: z.string().trim().min(1).max(2000),
    instructions: z.string().trim().max(4000),
    capacity: z.number().int().min(1).max(1_000_000),
  })
  .refine(
    (d) =>
      new Date(d.monday + 'T12:00:00Z').getUTCDay() === 1 &&
      new Set(d.lines.map((l) => l.productId)).size === d.lines.length,
  );
export type PreorderDraft = z.infer<typeof preorderDraftSchema>;
