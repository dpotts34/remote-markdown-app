export class NotTextError extends Error {
  constructor() {
    super('File content cannot be shown as text.');
    this.name = 'NotTextError';
  }
}

export function decodeTextContent(bytes: Uint8Array): string | null {
  for (const byte of bytes) if (byte === 0) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}
