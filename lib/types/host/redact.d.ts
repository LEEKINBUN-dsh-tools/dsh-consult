/** Outbound redaction. Everything sent to the relay passes through here; the
 * relay key itself is never part of a packet, and error text is redacted too. */
export interface RedactResult {
    text: string;
    redacted: boolean;
}
export declare function redact(text: string, extraSecrets?: string[]): RedactResult;
