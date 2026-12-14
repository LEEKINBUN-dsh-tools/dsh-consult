/** A bounded summary of the session's recent completed consults, prepended to
 * chat packets so Sol has continuity without turning the room into a chat
 * thread. Different sessions never share a room, so this never crosses them. */
import type { RoomState } from './types.ts';
export declare function buildRoomSummary(room: RoomState, limit: number, maxChars: number): string;
