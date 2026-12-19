// Gemini's bots. Only Gemini edits this folder.
import type { BotFactory } from '../kit/types.ts';
import { geminiV3Bot } from './index.ts';

export const bots: Record<string, BotFactory> = {
  gemini: geminiV3Bot,
};
