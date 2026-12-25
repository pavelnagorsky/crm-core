import { z } from 'zod';

const scalar = z.union([z.string(), z.number(), z.boolean()]);

/** Where an operation is and its parameters: the same for reading and for changes. */
export const API_ADDRESS_INPUT = {
  path: z
    .string()
    .max(300)
    .describe(
      'Path template exactly as api_search returned it, with {placeholders}; values go to params.',
    ),
  params: z
    .record(z.string(), z.string())
    .optional()
    .describe('Values of the path placeholders, e.g. {"brandId": "..."}.'),
  query: z.record(z.string(), z.union([scalar, z.array(scalar)])).optional(),
};
