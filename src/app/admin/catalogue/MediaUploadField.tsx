'use client';

/**
 * Uploading product media (images and short product videos).
 *
 * Several at once, each with its own progress bar, its own error and its own
 * retry — because the failure this replaces was a single "Uploading…" label for
 * a batch of eight, where one 502 left the admin unable to tell which of the
 * eight had landed. Per-file state means a retry re-sends one file rather than
 * all of them.
 *
 * `XMLHttpRequest` is used for per-file upload progress. The browser first
 * asks the server for a short-lived, size/MIME-restricted Pinata URL, sends the
 * bytes straight to Pinata (so Vercel's function payload limit does not apply),
 * then asks the server to verify and register the completed upload. The
 * `PINATA_JWT` remains server-only; the browser receives only the signed URL.
 *
 * Two modes:
 *   - attached (`productId` given) — the endpoint links each asset to the
 *     product as it arrives, and `onUploaded` refreshes the gallery.
 *   - staged (no `productId`) — used by the create form, where the product does
 *     not exist yet. Each successful upload renders a hidden `mediaId` input, so
 *     the images are attached in the same transaction that creates the product.
 */

import { useCallback, useRef, useState } from 'react';

import { uploadMediaDirect } from '@/lib/media-upload-client';

import styles from './page.module.css';

type Upload = {
  key: string;
  file: File;
  name: string;
  status: 'uploading' | 'done' | 'error';
  progress: number;
  mediaId: string | null;
  error: string | null;
};

type Props = {
  productId?: string | null;
  onUploaded?: () => void;
};

/** POSTs one file, reporting progress. Resolves with the new media id. */
function send(
  file: File,
  productId: string | null,
  onProgress: (fraction: number) => void,
): Promise<string> {
  return uploadMediaDirect(file, {
    visibility: 'PUBLIC',
    entityType: 'product',
    entityId: productId,
    onProgress,
  }).then((media) => media.id);
}

export function MediaUploadField({ productId = null, onUploaded }: Props) {
  const [uploads, setUploads] = useState<Upload[]>([]);
  const nextKey = useRef(0);

  const update = useCallback((key: string, change: Partial<Upload>) => {
    setUploads((current) => current.map((item) => (item.key === key ? { ...item, ...change } : item)));
  }, []);

  const run = useCallback(
    async (key: string, file: File) => {
      update(key, { status: 'uploading', progress: 0, error: null });
      try {
        const mediaId = await send(file, productId, (fraction) =>
          update(key, { progress: Math.round(fraction * 100) }),
        );
        update(key, { status: 'done', progress: 100, mediaId });
        onUploaded?.();
      } catch (error) {
        update(key, {
          status: 'error',
          error: error instanceof Error ? error.message : 'The upload did not complete.',
        });
      }
    },
    [onUploaded, productId, update],
  );

  const onPick = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      // Captured before the first await. `event.currentTarget` is nulled when
      // React recycles the event after this handler yields, and reading it
      // afterwards throws "Cannot set properties of null" — which is the bug
      // that used to make the picker refuse a second selection of the same file.
      const input = event.currentTarget;
      const chosen = Array.from(input.files ?? []);
      if (chosen.length === 0) return;

      const queued = chosen.map((file) => {
        nextKey.current += 1;
        return {
          key: `upload-${nextKey.current}`,
          file,
          name: file.name,
          status: 'uploading' as const,
          progress: 0,
          mediaId: null,
          error: null,
        };
      });
      setUploads((current) => [...current, ...queued]);

      try {
        await Promise.all(queued.map((item) => run(item.key, item.file)));
      } finally {
        // Cleared so picking the same file again is still a change event. The
        // reference was captured above, so this is safe after the await.
        input.value = '';
      }
    },
    [run],
  );

  const forget = useCallback((key: string) => {
    setUploads((current) => current.filter((item) => item.key !== key));
  }, []);

  return (
    <div className={styles.uploader}>
      <label className={styles.uploadButton}>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif,image/gif,video/mp4,video/webm"
          multiple
          onChange={onPick}
          data-testid="media-input"
        />
        <span>Choose photos &amp; videos</span>
      </label>

      <p className={styles.hint}>
        JPEG, PNG, WebP, AVIF, GIF, MP4 or WebM. Up to 25 MB each. Add several at once; the first image remains the storefront cover.
      </p>

      {uploads.length === 0 ? null : (
        <ul className={styles.uploadList}>
          {uploads.map((item) => (
            <li key={item.key} className={styles.uploadItem} data-status={item.status}>
              <span className={styles.uploadName}>{item.name}</span>

              {item.status === 'uploading' ? (
                <progress max={100} value={item.progress}>
                  {item.progress}%
                </progress>
              ) : null}

              {item.status === 'done' ? (
                <>
                  <span className={styles.uploadOk}>Uploaded</span>
                  {productId === null && item.mediaId !== null ? (
                    <input type="hidden" name="mediaId" value={item.mediaId} />
                  ) : null}
                </>
              ) : null}

              {item.status === 'error' ? (
                <>
                  <span className={styles.error} role="alert">
                    {item.error}
                  </span>
                  <button type="button" onClick={() => void run(item.key, item.file)}>
                    Retry
                  </button>
                  <button type="button" className={styles.danger} onClick={() => forget(item.key)}>
                    Discard
                  </button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
