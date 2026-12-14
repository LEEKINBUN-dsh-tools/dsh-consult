/** Hard gate on exit_plan_mode. The brief approval gate is on by default; the
 * plan-review gate is opt-in, so the default remains the user's chosen soft
 * review. The guard is synchronous and reads the in-memory room. */
import type { ConsultConfig } from './config.ts';
import type { RoomStore } from './store.ts';
interface ToolsLike {
    guard(guard: (exec: unknown) => string | undefined): () => void;
}
export declare function registerGuard(tools: ToolsLike, store: RoomStore, config: ConsultConfig): () => void;
export {};
