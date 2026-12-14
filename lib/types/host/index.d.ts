import type { Context } from '@deepseek-ai/cordis';
import type { PublicConsult } from './types.ts';
export declare const name = "dsh-consult";
export declare const inject: string[];
export declare function apply(ctx: Context, rawConfig?: unknown): void;
export type { PublicConsult };
