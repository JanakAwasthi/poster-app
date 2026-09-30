import { SITE_URL } from "@app/lib/env";
import { supabase } from "@app/lib/supabase/client";
import { fail, type ActionResult } from "@app/lib/results";

/**
 * Upload pipeline for the web app's private-bucket endpoint
 * (`POST /api/upload`, see poster/src/app/api/upload/route.ts).
 *
 * The route re-validates auth (Bearer), bucket, size (8 MB posters), MIME
 * and magic bytes, then writes under `${userId}/${uuid}.${ext}` and returns
 * `{ path }`. Transport is XMLHttpRequest rather than fetch because RN's
 * XHR exposes `upload.onprogress`, which the composer needs for real
 * per-photo progress; retries (network / 429 / 5xx, two extra attempts with
 * backoff) and cancel are handled here so every screen shares one contract.
 */

export type UploadBucket = "posters" | "avatars" | "evidence";

export type UploadTicket = {
  result: Promise<ActionResult<{ path: string }>>;
  cancel: () => void;
};

type Attempt =
  | { ok: true; path: string }
  | { ok: false; error: string; retryable: boolean };

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 600;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * A fresh Bearer the route will accept: sessions older than ~59 minutes are
 * refreshed up front (the route verifies the token server-side, so a stale
 * one would bounce as `unauthorized`), and a forced refresh is available for
 * the retry path when a token expires mid-queue.
 */
async function accessToken(forceRefresh = false): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return null;
  const expiresAtMs = (session.expires_at ?? 0) * 1000;
  const stale = forceRefresh || expiresAtMs - Date.now() < 60_000;
  if (!stale) return session.access_token;
  const { data: refreshed } = await supabase.auth.refreshSession();
  return refreshed.session?.access_token ?? session.access_token;
}

function xhrUpload(
  bucket: UploadBucket,
  localUri: string,
  token: string,
  options: {
    mimeType: string;
    filename: string;
    onProgress?: (fraction: number) => void;
    register: (xhr: XMLHttpRequest) => void;
  },
): Promise<Attempt> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    options.register(xhr);

    xhr.open("POST", `${SITE_URL}/api/upload`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.timeout = 60_000;
    xhr.responseType = "text";

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        options.onProgress?.(Math.min(1, event.loaded / event.total));
      }
    };

    xhr.onload = () => {
      let body: { path?: string; error?: string } | null = null;
      try {
        body = JSON.parse(xhr.responseText) as {
          path?: string;
          error?: string;
        } | null;
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && body?.path) {
        resolve({ ok: true, path: body.path });
        return;
      }
      const retryable =
        xhr.status === 429 || xhr.status === 0 || xhr.status >= 500;
      resolve({
        ok: false,
        error: body?.error ?? `upload_failed_${xhr.status}`,
        retryable,
      });
    };

    xhr.onerror = () => resolve({ ok: false, error: "network", retryable: true });
    xhr.ontimeout = () => resolve({ ok: false, error: "network", retryable: true });
    xhr.onabort = () => resolve({ ok: false, error: "cancelled", retryable: false });

    const form = new FormData();
    form.append("bucket", bucket);
    form.append("file", {
      uri: localUri,
      name: options.filename,
      type: options.mimeType,
    } as unknown as Blob);
    xhr.send(form);
  });
}

/**
 * Compress-then-upload is the caller's job (see the composer); this only
 * ships the bytes. Cancelling aborts the in-flight request and settles the
 * promise with `cancelled` — no retry after an abort.
 */
export function uploadImage(
  bucket: UploadBucket,
  localUri: string,
  options: {
    mimeType?: string;
    filename?: string;
    onProgress?: (fraction: number) => void;
  } = {},
): UploadTicket {
  const mimeType = options.mimeType ?? "image/jpeg";
  const filename = options.filename ?? "photo.jpg";

  let aborted = false;
  let active: XMLHttpRequest | null = null;
  const cancel = () => {
    aborted = true;
    active?.abort();
  };

  const result = (async (): Promise<ActionResult<{ path: string }>> => {
    let token = await accessToken();
    if (!token) return fail("auth");

    let refreshed = false;
    let last: Attempt = { ok: false, error: "error", retryable: false };
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (aborted) return fail("cancelled");
      if (attempt > 0) await sleep(RETRY_DELAY_MS * attempt);
      last = await xhrUpload(bucket, localUri, token, {
        mimeType,
        filename,
        onProgress: options.onProgress,
        register: (xhr) => {
          active = xhr;
        },
      });
      if (last.ok) return { ok: true, path: last.path };
      // The route's own Bearer check bounced us — refresh once and retry
      // instead of surfacing "session expired" for a session we can renew.
      if (last.error === "unauthorized" && !refreshed) {
        refreshed = true;
        const fresh = await accessToken(true);
        if (!fresh) return fail("auth");
        token = fresh;
        attempt -= 1;
        continue;
      }
      if (!last.retryable) return fail(last.error);
    }
    return fail(last.ok ? "error" : last.error);
  })();

  return { result, cancel };
}

/** Friendly labels for the error codes `/api/upload` can reply with. */
export function uploadErrorMessage(error: string): string {
  switch (error) {
    case "auth":
      return "Sign in to upload photos.";
    case "unauthorized":
      return "Your session expired. Sign in and try again.";
    case "file_too_large":
      return "That photo is too large (max 8 MB).";
    case "unsupported_type":
    case "bad_content":
      return "That file type isn't supported.";
    case "cancelled":
      return "Upload cancelled.";
    case "network":
      return "Upload failed. Check your connection and try again.";
    default:
      return "Upload failed. Please try again.";
  }
}
