import type { Meta } from '@uppy/core'
import type { XHRUploadOptions } from '@uppy/xhr-upload'

/** What /api/zim/upload answers: `added` once the file is registered, `message` on a refusal. */
export type ZimUploadResponse = { message?: string; added?: number }

/**
 * XHRUpload options for the ZIM uploader.
 *
 * Uppy retries a failed request three times by default, and an XHR upload starts again from
 * the first byte. A refusal (a duplicate name, not a ZIM file) fails the same way each time,
 * after re-sending a file of up to 20 GB, so retrying is left to the Dashboard's Retry button.
 *
 * Uppy 5 has no `getResponseError`: without the hook below a refusal ends in Uppy's own
 * "network error ... blocked by a firewall" message. An error thrown from `onAfterResponse`
 * becomes the file's upload error, so the Dashboard shows the server's `message` instead.
 */
export const zimXhrUploadOptions: XHRUploadOptions<Meta, ZimUploadResponse> = {
  endpoint: '/api/zim/upload',
  fieldName: 'file',
  shouldRetry: () => false,
  onAfterResponse: (xhr) => {
    if (xhr.status >= 200 && xhr.status < 300) return
    let message = 'Upload failed'
    try {
      const body = JSON.parse(xhr.responseText)
      if (body?.message) message = body.message
    } catch {}
    throw new Error(message)
  },
}
