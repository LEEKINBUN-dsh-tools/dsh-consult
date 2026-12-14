/** Client half: one additive entry in the conversation view ring, next to the
 * Statistics tab. The component owns its own fetch; no session event is added. */
import type { Context } from '@deepseek-ai/cordis';
export declare const inject: string[];
export declare function apply(ctx: Context): void;
