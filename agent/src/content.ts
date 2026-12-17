import type { Part } from '@google/genai';

/** Joins visible text, leaving out the model's private reasoning. */
export function textOf(parts: Part[] = []): string {
  return parts
    .filter((part) => part.text && !part.thought)
    .map((part) => part.text)
    .join('');
}
