import { z } from 'zod';

const DECIMAL = /^-?\d+(\.\d+)?$/;

/**
 * A number that may also arrive as text: qwen3:8b sometimes sends "250.00" instead of 250. Anything
 * that is not plainly a number, such as "50 * 0.9", is still rejected. The model is told "number".
 */
export function numberArgument(description: string) {
  return z
    .preprocess((value) => (typeof value === 'string' && DECIMAL.test(value) ? Number(value) : value), z.number())
    .describe(description);
}
