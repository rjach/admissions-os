import { v2 as cloudinary } from 'cloudinary';
import { AppError } from '../errors';
import {
  assertKeyBelongsToOrg,
  assertShortLived,
  newQuarantineKey,
  type DocumentStorage,
} from './storage';

const MILLISECONDS_PER_SECOND = 1000;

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

function nowInSeconds(): number {
  return Math.floor(Date.now() / MILLISECONDS_PER_SECOND);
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
      assertKeyBelongsToOrg(storageKey, orgId);
      assertShortLived(ttlSeconds);
      return cloudinary.utils.private_download_url(storageKey, '', {
        type: DELIVERY_TYPE,
        resource_type: kind,
        expires_at: nowInSeconds() + ttlSeconds,
        attachment: true,
      });
    },
  };
}

/**
 * Used when no storage credentials are set, which is allowed outside
 * production. Every call reports that storage is not configured.
 */
export const unconfiguredStorage: DocumentStorage = {
  createUploadTicket() {
    throw new AppError('storage_not_configured', 'File storage is not set up');
  },
  createDownloadUrl() {
    throw new AppError('storage_not_configured', 'File storage is not set up');
  },
};
