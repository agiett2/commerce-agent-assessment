import type { Content, FunctionDeclaration, Schema } from '@google/genai';
import { textOf } from '../../content.js';
import type { IOllamaMessage, IOllamaTool } from '../models/ollama.model.js';

/** Conversions from the Gemini-style types ADK uses to Ollama's wire types. */

/** Converts ADK's conversation into Ollama chat messages. */
export function toOllamaMessages(contents: Content[]): IOllamaMessage[] {
  return contents.flatMap(toMessages);
}

/** One ADK content can hold several tool responses, each of which is its own Ollama message. */
function toMessages({ role, parts = [] }: Content): IOllamaMessage[] {
  const messages: IOllamaMessage[] = parts
    .filter((part) => part.functionResponse)
    .map(({ functionResponse }) => ({
      role: 'tool',
      tool_name: functionResponse?.name,
      content: JSON.stringify(functionResponse?.response ?? {}),
    }));

  const content = textOf(parts);
  const toolCalls = parts.flatMap(({ functionCall }) =>
    functionCall?.name ? [{ function: { name: functionCall.name, arguments: functionCall.args ?? {} } }] : [],
  );
  if (content || toolCalls.length > 0) {
    messages.push({
      role: role === 'model' ? 'assistant' : 'user',
      content,
      ...(toolCalls.length > 0 && { tool_calls: toolCalls }),
    });
  }
  return messages;
}

/** Converts a tool declaration into an Ollama tool, with its parameters as JSON Schema. */
export function toOllamaTool(declaration: FunctionDeclaration): IOllamaTool {
  return {
    type: 'function',
    function: {
      name: declaration.name ?? '',
      description: declaration.description ?? '',
      parameters: declaration.parametersJsonSchema ?? toJsonSchema(declaration.parameters ?? {}),
    },
  };
}

/** Gemini schemas are JSON Schema with upper-case type names. */
function toJsonSchema(schema: Schema): Record<string, unknown> {
  return {
    type: (schema.type ?? 'OBJECT').toLowerCase(),
    ...(schema.description && { description: schema.description }),
    ...(schema.enum && { enum: schema.enum }),
    ...(schema.required && { required: schema.required }),
    ...(schema.items && { items: toJsonSchema(schema.items) }),
    ...(schema.properties && {
      properties: Object.fromEntries(
        Object.entries(schema.properties).map(([name, property]) => [name, toJsonSchema(property)]),
      ),
    }),
  };
}
