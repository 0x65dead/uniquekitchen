'use client';

import { useState } from 'react';

export function KitchenMediaUpload({
  requestId,
}: {
  requestId: string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const files = Array.from(input.files ?? []);

    if (!files.length) return;

    setBusy(true);
    setMessage('Uploading…');

    try {
      for (const file of files) {
        const formData = new FormData();

        formData.append('file', file);
        formData.append('visibility', 'PRIVATE');
        formData.append('entityType', 'kitchen_request');
        formData.append('entityId', requestId);

        const response = await fetch('/api/media', {
          method: 'POST',
          body: formData,
        });

        if (!response.ok) {
          const data = await response.json().catch(() => null);

          throw new Error(
            data?.error ||
              data?.message ||
              `Upload failed (${response.status})`,
          );
        }
      }

      setMessage(
        `${files.length} file${files.length === 1 ? '' : 's'} uploaded.`,
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Upload failed.',
      );
    } finally {
      setBusy(false);
      input.value = '';
    }
  }

  return (
    <div
      style={{
        marginTop: '1.5rem',
        padding: '1rem',
        border: '1px solid var(--uk-line)',
        borderRadius: '.7rem',
      }}
    >
      <strong>Share room photos or videos</strong>

      <p className="uk-hint">
        Private files are only accessible to you and our staff.
        Maximum upload size follows the server media setting.
      </p>

      <input
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm"
        multiple
        disabled={busy}
        onChange={onChange}
      />

      {message ? <p role="status">{message}</p> : null}
    </div>
  );
}
