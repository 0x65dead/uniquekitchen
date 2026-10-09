'use client';

/**
 * Browser-to-Pinata media upload.
 *
 * The application only handles a small JSON intent request and a small JSON
 * completion request. File bytes go straight to a short-lived signed Pinata URL,
 * avoiding Vercel's function request-body cap while keeping PINATA_JWT server-only.
 */

export type DirectUploadVisibility = 'PUBLIC' | 'PRIVATE';

export interface DirectUploadOptions {
  visibility: DirectUploadVisibility;
  entityType: 'product' | 'kitchen_request';
  entityId: string | null;
  altText?: string | null;
  sortOrder?: number;
  onProgress?: (fraction: number) => void;
}

export interface DirectUploadResult {
  id: string;
  cid: string;
  visibility: DirectUploadVisibility;
  sizeBytes: number;
  mimeType: string;
}

interface SignedUploadResponse {
  intentId?: string;
  uploadUrl?: string;
  network?: 'public' | 'private';
  filename?: string;
  error?: string;
}

interface PinataUploadResponse {
  data?: { id?: string };
}

export async function uploadMediaDirect(
  file: File,
  options: DirectUploadOptions,
): Promise<DirectUploadResult> {
  const signedResponse = await fetch('/api/media/signed-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      visibility: options.visibility,
      entityType: options.entityType,
      entityId: options.entityId,
      altText: options.altText,
      sortOrder: options.sortOrder ?? 0,
    }),
  });

  const signed = await signedResponse.json().catch(() => null) as SignedUploadResponse | null;
  const expectedNetwork = options.visibility.toLowerCase() as 'public' | 'private';
  if (
    !signedResponse.ok ||
    !signed?.intentId ||
    !signed.uploadUrl ||
    !signed.filename ||
    signed.network !== expectedNetwork
  ) {
    throw new Error(signed?.error ?? 'Could not start that upload.');
  }

  const safeFile = new File([file], signed.filename, {
    type: file.type,
    lastModified: file.lastModified,
  });
  const formData = new FormData();
  formData.append('file', safeFile);
  formData.append('network', expectedNetwork);

  const pinata = await new Promise<PinataUploadResponse>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', signed.uploadUrl!);
    request.timeout = 5 * 60 * 1000;
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) options.onProgress?.(event.loaded / event.total);
    });
    request.addEventListener('error', () => reject(new Error('The connection dropped mid-upload.')));
    request.addEventListener('abort', () => reject(new Error('Upload cancelled.')));
    request.addEventListener('timeout', () => reject(new Error('The upload timed out. Try again on a steadier connection.')));
    request.addEventListener('load', () => {
      let data: PinataUploadResponse | null = null;
      try {
        data = JSON.parse(request.responseText) as PinataUploadResponse;
      } catch {
        data = null;
      }
      if (request.status < 200 || request.status >= 300 || !data?.data?.id) {
        reject(new Error('The media service rejected the upload. Try again in a moment.'));
        return;
      }
      resolve(data);
    });
    request.send(formData);
  });

  const providerFileId = pinata.data?.id;
  if (!providerFileId) throw new Error('The media service returned no file identifier.');

  const completedResponse = await fetch('/api/media/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({ intentId: signed.intentId, providerFileId }),
  });
  const completed = await completedResponse.json().catch(() => null) as
    | DirectUploadResult & { error?: string }
    | null;

  if (!completedResponse.ok || !completed?.id || !completed.cid) {
    throw new Error(completed?.error ?? 'The uploaded file could not be verified.');
  }
  return completed;
}
