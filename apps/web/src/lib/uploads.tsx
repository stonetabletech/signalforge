import { useEffect, useState } from 'react';
import { cachedUploadUrl, uploadObjectUrl } from '../backend/storage';
import { useStore } from '../store';

/** The stored-upload id behind a photo URL (`upload:<id>`), if it is one. */
export function uploadId(url: string | undefined): string | undefined {
  return url?.startsWith('upload:') ? url.slice(7) : undefined;
}

/**
 * A URL the browser can show for a photo. Photos live in this browser's storage
 * and are referenced as `upload:<id>`; other URLs pass through unchanged.
 */
export function useUploadUrl(url: string | undefined): string | undefined {
  const id = uploadId(url);
  const [loaded, setLoaded] = useState<{ id: string; src?: string }>();
  // Goes up when cloud sync downloads photos, so missing ones are looked for again.
  const downloads = useStore((s) => s.uploadsVersion);
  useEffect(() => {
    if (!id || cachedUploadUrl(id)) return;
    let live = true;
    void uploadObjectUrl(id).then((src) => live && setLoaded({ id, src }));
    return () => {
      live = false;
    };
  }, [id, downloads]);
  if (!id) return url;
  return cachedUploadUrl(id) ?? (loaded?.id === id ? loaded.src : undefined);
}

/** An <img> for a stored photo. */
export function UploadImg({ url, ...rest }: { url: string | undefined } & Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'>) {
  const src = useUploadUrl(url);
  return src ? <img src={src} {...rest} /> : <span className={`${rest.className ?? ''} thumb-missing`} title="Photo not in this browser" />;
}

/** A thumbnail that opens the full photo in a new tab. */
export function PhotoLink({ url, caption }: { url: string; caption?: string }) {
  const src = useUploadUrl(url);
  if (!src) return <span className="thumb-missing" title="Photo not in this browser" />;
  return (
    <a href={src} target="_blank" rel="noreferrer">
      <img src={src} alt={caption ?? 'photo'} />
    </a>
  );
}
