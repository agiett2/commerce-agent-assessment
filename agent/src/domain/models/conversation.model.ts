/** One message of the conversation as plain text, without tool calls and their results. */
export interface IMessage {
  from: 'administrator' | 'assistant';
  text: string;
}
