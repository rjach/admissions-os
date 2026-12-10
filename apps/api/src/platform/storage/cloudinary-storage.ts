import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { v2 as cloudinary } from 'cloudinary';
import { z } from 'zod';
import { AppError } from '../errors';
import {
  assertKeyBelongsToOrg,
  assertKeyInFolder,
  assertShortLived,
  newQuarantineKey,
  releasedKeyFor,
  STORED_FILE_KINDS,
  type DocumentStorage,
  type StoredFileDescription,
  type StoredFileKind,
} from './storage';

const MILLISECONDS_PER_SECOND = 1000;
const HTTP_NOT_FOUND = 404;
/** The read link is used at once, by this server, so it needs only seconds. */
const READ_LINK_SECONDS = 60;
const READ_TIMEOUT_MS = 120_000;

/**
 * "authenticated" is Cloudinary's strictest delivery type: neither the file
 * nor anything derived from it can be fetched without a signature.
 */
const DELIVERY_TYPE = 'authenticated';

export interface CloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

/** A failed call to the store. The message holds a status at most: never a URL, a signature or a vendor payload. */
export class StorageRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageRequestError';
  }
}

const ResourceDetailsSchema = z.object({
  bytes: z.number().int().nonnegative(),
  format: z.string().optional(),
  pages: z.number().int().nonnegative().optional(),
});
const RenamedResourceSchema = z.object({ type: z.literal(DELIVERY_TYPE) });
const StoredExportSchema = z.object({
  type: z.literal(DELIVERY_TYPE),
  bytes: z.number().int().nonnegative(),
});
/** Exports are zip files. Cloudinary stores anything that is not an image or video as raw. */
const EXPORT_KIND: StoredFileKind = 'raw';
const DestroyResultSchema = z.object({ result: z.enum(['ok', 'not found']) });
const VendorErrorSchema = z.object({ error: z.object({ http_code: z.number() }) });

function nowInSeconds(): number {
  return Math.floor(Date.now() / MILLISECONDS_PER_SECOND);
}

/**
 * Streams an export into the store with Cloudinary's chunked upload, so the
 * file is never held whole in memory. A failure on either side ends both.
 */
function uploadExport(storageKey: string, body: Readable): Promise<{ bytes: number }> {
  return new Promise((resolve, reject) => {
    const upload = cloudinary.uploader.upload_chunked_stream(
      {
        public_id: storageKey,
        resource_type: EXPORT_KIND,
        type: DELIVERY_TYPE,
        // A retried export job writes the same key again.
        overwrite: true,
        invalidate: true,
      },
      (error, result) => {
        if (error) {
          reject(
            new StorageRequestError(
              `Storing the export failed with status ${vendorStatus({ error })}`,
            ),
          );
          return;
        }
        const stored = StoredExportSchema.safeParse(result);
        if (!stored.success) {
          reject(new StorageRequestError('Storing the export returned an unexpected answer'));
          return;
        }
        resolve({ bytes: stored.data.bytes });
      },
    );
    body.once('error', () => {
      // The cause is dropped: it may come from a document read whose error names a URL.
      upload.destroy();
      reject(new StorageRequestError('The export stream failed before it was stored'));
    });
    body.pipe(upload);
  });
}

function vendorStatus(rejection: unknown): string {
  const parsed = VendorErrorSchema.safeParse(rejection);
  return parsed.success ? String(parsed.data.error.http_code) : 'unknown';
}

/**
 * Runs one SDK call. The SDK rejects with an object that carries the request
 * options, so that object is replaced by an error holding only the status.
 */
async function callStore(operation: string, call: () => Promise<unknown>): Promise<unknown> {
  try {
    return await call();
  } catch (rejection) {
    throw new StorageRequestError(`${operation} failed with status ${vendorStatus(rejection)}`);
  }
}

async function findResource(
  storageKey: string,
  kind: StoredFileKind,
): Promise<StoredFileDescription | undefined> {
  let details: unknown;
  try {
    details = await cloudinary.api.resource(storageKey, {
      resource_type: kind,
      type: DELIVERY_TYPE,
      pages: true,
    });
  } catch (rejection) {
    const status = vendorStatus(rejection);
    if (status === String(HTTP_NOT_FOUND)) return undefined;
    throw new StorageRequestError(`Reading file details failed with status ${status}`);
  }
  const parsed = ResourceDetailsSchema.parse(details);
  return {
    kind,
    bytes: parsed.bytes,
    format: parsed.format ?? '',
    ...(parsed.pages === undefined ? {} : { pages: parsed.pages }),
  };
}

/**
 * Document storage on Cloudinary.
 *
 * Downloads use Cloudinary's private download URL, which carries an expiry
 * time. Its ordinary signed delivery URLs do not expire and must never be
 * used for documents.
 */
export function createCloudinaryStorage(credentials: CloudinaryCredentials): DocumentStorage {
  cloudinary.config({
    cloud_name: credentials.cloudName,
    api_key: credentials.apiKey,
    api_secret: credentials.apiSecret,
    secure: true,
  });

  return {
    createUploadTicket(orgId) {
      const storageKey = newQuarantineKey(orgId);
      const signedFields = {
        public_id: storageKey,
        timestamp: String(nowInSeconds()),
        type: DELIVERY_TYPE,
        overwrite: 'false',
      };
      const signature = cloudinary.utils.api_sign_request(signedFields, credentials.apiSecret);
      return {
        uploadUrl: `https://api.cloudinary.com/v1_1/${credentials.cloudName}/auto/upload`,
        fields: { ...signedFields, api_key: credentials.apiKey, signature },
        storageKey,
      };
    },

    createDownloadUrl({ orgId, storageKey, kind, ttlSeconds }) {
      assertKeyInFolder(storageKey, orgId, 'documents');
      assertShortLived(ttlSeconds);
      return cloudinary.utils.private_download_url(storageKey, '', {
        type: DELIVERY_TYPE,
        resource_type: kind,
        expires_at: nowInSeconds() + ttlSeconds,
        attachment: true,
      });
    },

    // Uploads use resource type "auto", so the kind Cloudinary chose is not
    // known here. The details call needs it, so each kind is tried in turn:
    // image first, because every allowed type (PDF included) is stored as one.
    async describe({ orgId, storageKey }) {
      assertKeyBelongsToOrg(storageKey, orgId);
      for (const kind of STORED_FILE_KINDS) {
        const description = await findResource(storageKey, kind);
        if (description) return description;
      }
      throw new StorageRequestError('Reading file details failed with status 404');
    },

    async openReadStream({ orgId, storageKey, kind, format }) {
      assertKeyBelongsToOrg(storageKey, orgId);
      const readUrl = cloudinary.utils.private_download_url(storageKey, format, {
        type: DELIVERY_TYPE,
        resource_type: kind,
        expires_at: nowInSeconds() + READ_LINK_SECONDS,
      });
      let response: Response;
      try {
        response = await fetch(readUrl, { signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
      } catch {
        // The network error is dropped on purpose: its cause can hold the signed URL.
        throw new StorageRequestError('Reading the file failed before a response');
      }
      if (!response.ok || response.body === null) {
        throw new StorageRequestError(`Reading the file failed with status ${response.status}`);
      }
      // The DOM and Node typings name the same web stream differently.
      return Readable.fromWeb(response.body as WebReadableStream<Uint8Array>);
    },

    async release({ orgId, storageKey, kind }) {
      const documentKey = releasedKeyFor(storageKey, orgId);
      const renamed = await callStore('Releasing the file', () =>
        cloudinary.uploader.rename(storageKey, documentKey, {
          resource_type: kind,
          type: DELIVERY_TYPE,
          to_type: DELIVERY_TYPE,
          overwrite: false,
          invalidate: true,
        }),
      );
      RenamedResourceSchema.parse(renamed);
      return documentKey;
    },

    async remove({ orgId, storageKey, kind }) {
      assertKeyInFolder(storageKey, orgId, 'quarantine');
      const destroyed = await callStore('Removing the file', () =>
        cloudinary.uploader.destroy(storageKey, {
          resource_type: kind,
          type: DELIVERY_TYPE,
          invalidate: true,
        }),
      );
      DestroyResultSchema.parse(destroyed);
    },

    async storeExport({ orgId, storageKey, body }) {
      assertKeyInFolder(storageKey, orgId, 'exports');
      return uploadExport(storageKey, body);
    },

    createExportDownloadUrl({ orgId, storageKey, ttlSeconds }) {
      assertKeyInFolder(storageKey, orgId, 'exports');
      assertShortLived(ttlSeconds);
      return cloudinary.utils.private_download_url(storageKey, '', {
        type: DELIVERY_TYPE,
        resource_type: EXPORT_KIND,
        expires_at: nowInSeconds() + ttlSeconds,
        attachment: true,
      });
    },

    async removeExport({ orgId, storageKey }) {
      assertKeyInFolder(storageKey, orgId, 'exports');
      const destroyed = await callStore('Removing the export', () =>
        cloudinary.uploader.destroy(storageKey, {
          resource_type: EXPORT_KIND,
          type: DELIVERY_TYPE,
          invalidate: true,
        }),
      );
      DestroyResultSchema.parse(destroyed);
    },
  };
}

function notConfiguredError(): AppError {
  return new AppError('storage_not_configured', 'File storage is not set up');
}

/**
 * Used when no storage credentials are set, which is allowed outside
 * production. Every call reports that storage is not configured.
 */
export const unconfiguredStorage: DocumentStorage = {
  createUploadTicket() {
    throw notConfiguredError();
  },
  createDownloadUrl() {
    throw notConfiguredError();
  },
  describe: () => Promise.reject(notConfiguredError()),
  openReadStream: () => Promise.reject(notConfiguredError()),
  release: () => Promise.reject(notConfiguredError()),
  remove: () => Promise.reject(notConfiguredError()),
  storeExport: () => Promise.reject(notConfiguredError()),
  createExportDownloadUrl() {
    throw notConfiguredError();
  },
  removeExport: () => Promise.reject(notConfiguredError()),
};
