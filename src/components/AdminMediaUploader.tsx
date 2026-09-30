'use client';

import { useState } from 'react';

export function AdminMediaUploader({
  productId,
}: {
  productId: string;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function change(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const files = Array.from(input.files ?? []);

    if (!files.length) return;

    setBusy(true);
    setMsg('Uploading…');

    try {
      for (const file of files) {
        const formData = new FormData();

        formData.append('file', file);
        formData.append('visibility', 'PUBLIC');
        formData.append('entityType', 'product');
        formData.append('entityId', productId);
        formData.append('altText', file.name);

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

      setMsg(
        files.length === 1
          ? '1 file uploaded.'
          : `${files.length} files uploaded.`,
      );
    } catch (error) {
      setMsg(error instanceof Error ? error.message : 'Upload failed');
    } finally {
      setBusy(false);
      input.value = '';
    }
  }

  return (
    <span>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        multiple
        disabled={busy}
        onChange={change}
      />
      {msg ? <small>{msg}</small> : null}
    </span>
  );
}
