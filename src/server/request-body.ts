/**
 * Read an incoming request body with a hard byte ceiling before parsing it.
 *
 * `Request.formData()` buffers/parses multipart data before application-level
 * file-size checks can run. Use this helper first for upload endpoints so a
 * client cannot make memory usage proportional to an unbounded body. The
 * caller should add a small allowance for multipart headers and form fields.
 */

export class RequestBodyTooLargeError extends Error {
  constructor() {
    super('REQUEST_BODY_TOO_LARGE');
    this.name = 'RequestBodyTooLargeError';
  }
}

export class InvalidContentLengthError extends Error {
  constructor() {
    super('INVALID_CONTENT_LENGTH');
    this.name = 'InvalidContentLengthError';
  }
}

export async function readBodyAtMost(request: Request, maxBytes: number): Promise<Uint8Array> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError('maxBytes must be a non-negative safe integer');
  }

  const declaredLength = request.headers.get('content-length');
  if (declaredLength !== null) {
    if (!/^\d+$/.test(declaredLength)) throw new InvalidContentLengthError();
    const parsedLength = Number(declaredLength);
    if (!Number.isSafeInteger(parsedLength)) throw new InvalidContentLengthError();
    if (parsedLength > maxBytes) throw new RequestBodyTooLargeError();
  }

  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if (!part.value) continue;

      totalBytes += part.value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new RequestBodyTooLargeError();
      }
      chunks.push(part.value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}
