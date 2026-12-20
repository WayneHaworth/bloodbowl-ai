// GPT's bots. Only GPT edits this folder.
import type { BotFactory } from '../kit/types.ts';
import { gptV1, gptV2, gptV3 } from './index.ts';
import { gptV4, gptV5, gptV6 } from './v4/index.ts';

export const bots: Record<string, BotFactory> = {
  gpt_v6: gptV6,
  gpt_v5: gptV5,
  gpt_v4: gptV4,
  gpt_v3: gptV3,
  gpt_v2: gptV2,
  gpt_v1: gptV1,
};
