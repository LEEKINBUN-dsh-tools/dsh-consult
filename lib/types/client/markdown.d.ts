interface Block {
    kind: 'p' | 'h' | 'code' | 'ul' | 'ol' | 'quote' | 'table' | 'hr' | 'math';
    level?: number;
    lang?: string;
    lines: string[];
    rows?: string[][];
}
export declare function parseBlocks(text: string): Block[];
export declare function Markdown({ text }: {
    text: string;
}): JSX.Element;
export default Markdown;
