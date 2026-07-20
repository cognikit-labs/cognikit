// @cognikit/core - Core types and primitives for the CogniKit ecosystem
export const VERSION = '0.0.0';

export type ID = string;

export interface Message {
  id: ID;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  createdAt: Date;
}
