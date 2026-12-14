export declare class FileAccessError extends Error {
    readonly code: string;
    constructor(code: string, message: string);
}
export interface ReadFileResult {
    path: string;
    bytes: number;
    text: string;
}
export declare function readWorkspaceFile(root: string, requested: string, maxBytes: number): ReadFileResult;
