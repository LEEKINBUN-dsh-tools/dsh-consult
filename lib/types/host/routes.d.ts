import type { ConsultConfig } from './config.ts';
import type { RoomStore } from './store.ts';
import { type Consult } from './types.ts';
interface WebServerLike {
    register(route: {
        kind: 'exact' | 'prefix';
        path: string;
        handler: (req: ReqLike, res: ResLike) => void | Promise<void>;
    }): () => void;
}
interface ReqLike {
    method?: string;
    url?: string;
    headers: Record<string, string | string[] | undefined>;
    on(event: string, fn: (chunk?: Buffer) => void): void;
}
interface ResLike {
    writeHead(status: number, headers?: Record<string, string>): void;
    end(chunk?: string | Buffer): void;
}
export interface RouteDeps {
    store: RoomStore;
    config: ConsultConfig;
    now: () => string;
    /** Directory holding katex.css and fonts/, served under /dsh-consult/assets. */
    assetsDir?: string;
    onAnswer: (sessionId: string, consultId: string, text: string) => void;
    onUserChat: (sessionId: string, text: string) => {
        ok: true;
    } | {
        ok: false;
        error: string;
    };
}
export declare function registerRoutes(webServer: WebServerLike, deps: RouteDeps): Array<() => void>;
export type { Consult };
