/**
 * HAKI Native Media & Document File Adapter
 * (`expo-file-system` ~58.0.17 OO API + `expo-image-picker` ~58.0.10 + `expo-document-picker` ~58.0.5 + `expo-sharing` ~58.0.24)
 *
 * Guarantees:
 * - Uses modern SDK 58 `Paths`, `File`, `Directory` exclusively (zero legacy `documentDirectory`/`copyAsync`).
 * - Uses modern SDK 58 `mediaTypes: ['images']` (zero deprecated `MediaTypeOptions`).
 * - Persists chosen avatars and mirror selfies into `Paths.document/haki-media/` so URIs survive
 *   OS cache eviction and app restarts, and cleans up previous managed avatar files when replaced/removed.
 */

import type * as DocumentPickerModule from 'expo-document-picker';
import type * as FileSystemModule from 'expo-file-system';
import type * as ImagePickerModule from 'expo-image-picker';
import type * as MediaLibraryModule from 'expo-media-library';
import type * as SharingModule from 'expo-sharing';
import { registerAvatarCleanupHandler } from '../state/preferencesStore';

function getFileSystem(): typeof FileSystemModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-file-system') as typeof FileSystemModule;
}

function getDocumentPicker(): typeof DocumentPickerModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-document-picker') as typeof DocumentPickerModule;
}

function getImagePicker(): typeof ImagePickerModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-image-picker') as typeof ImagePickerModule;
}

function getSharing(): typeof SharingModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-sharing') as typeof SharingModule;
}

function getMediaLibrary(): typeof MediaLibraryModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-media-library') as typeof MediaLibraryModule;
}

const PERSISTENT_MEDIA_SUBDIR = 'haki-media';
const POSTER_CACHE_SUBDIR = 'haki-poster-cache';
const ALLOWED_IMPORT_EXTENSIONS = ['.csv', '.txt', '.json', '.haki'] as const;
const MANAGED_MEDIA_BASENAME_RE = /^(avatar|selfie)-[a-zA-Z0-9._-]+$/;
export const MAX_IMPORT_BYTES = 15 * 1024 * 1024;

export interface PickedMediaResult {
  readonly status: 'picked' | 'cancelled' | 'permission_denied' | 'failed';
  readonly uri: string | null;
  readonly width?: number;
  readonly height?: number;
  readonly message?: string;
}

export interface PickedImportDocumentResult {
  readonly status: 'picked' | 'cancelled' | 'unsupported_format' | 'failed';
  readonly name: string | null;
  readonly uri: string | null;
  readonly mimeType: string | null;
  readonly text: string | null;
  readonly message?: string;
}

export interface ShareFileResult {
  readonly status: 'shared' | 'unavailable' | 'failed';
  readonly uri: string | null;
  readonly message: string;
}

export interface SaveGalleryResult {
  readonly status: 'saved' | 'permission_denied' | 'failed';
  readonly assetUri: string | null;
  readonly message: string;
}

function getPersistentMediaDir(): FileSystemModule.Directory {
  const { Directory, Paths } = getFileSystem();
  const dir = new Directory(Paths.document, PERSISTENT_MEDIA_SUBDIR);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

function getPosterCacheDir(): FileSystemModule.Directory {
  const { Directory, Paths } = getFileSystem();
  const dir = new Directory(Paths.cache, POSTER_CACHE_SUBDIR);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

function sanitizeFileExtension(uriOrName: string, fallbackExt: string): string {
  const cleanPath = uriOrName.split('?')[0]?.split('#')[0] ?? '';
  const dotIdx = cleanPath.lastIndexOf('.');
  if (dotIdx !== -1 && dotIdx < cleanPath.length - 1) {
    const rawExt = cleanPath.slice(dotIdx).toLowerCase();
    if (/^\.[a-z0-9]{1,6}$/.test(rawExt)) {
      return rawExt;
    }
  }
  return fallbackExt;
}

function sanitizeFileName(rawName: string, fallbackName: string): string {
  const trimmed = rawName.trim().replace(/[^a-zA-Z0-9._-]/g, '_');
  return trimmed.length > 0 ? trimmed.slice(0, 120) : fallbackName;
}

export function isManagedMediaUri(uri: string, managedDirUriOverride?: string): boolean {
  if (typeof uri !== 'string' || uri.length === 0) return false;
  try {
    const rawDir =
      managedDirUriOverride ??
      (() => {
        const { Directory, Paths } = getFileSystem();
        return new Directory(Paths.document, PERSISTENT_MEDIA_SUBDIR).uri;
      })();
    if (!rawDir) return false;
    const normalizedDir = rawDir.endsWith('/') ? rawDir : `${rawDir}/`;

    let decoded: string;
    try {
      decoded = decodeURIComponent(uri);
    } catch {
      return false;
    }

    if (!uri.startsWith(normalizedDir) || !decoded.startsWith(normalizedDir)) {
      return false;
    }

    const rawTail = uri.slice(normalizedDir.length);
    const decodedTail = decoded.slice(normalizedDir.length);

    for (const tail of [rawTail, decodedTail]) {
      if (!tail) return false;
      if (
        tail.includes('..') ||
        tail.includes('/') ||
        tail.includes('\\') ||
        tail.includes('?') ||
        tail.includes('#') ||
        tail.includes('%') ||
        tail.includes('\0')
      ) {
        return false;
      }
      if (!MANAGED_MEDIA_BASENAME_RE.test(tail)) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Safely deletes an old persisted avatar or selfie file stored inside HAKI's managed
 * `Paths.document/haki-media/` directory. Never touches external/system URIs.
 */
export function deletePersistedMediaFile(uri: string | null | undefined): boolean {
  if (!uri || uri.trim().length === 0) return false;
  if (!isManagedMediaUri(uri)) return false;
  try {
    const { File } = getFileSystem();
    const target = new File(uri);
    if (target.exists) {
      target.delete();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Safely deletes a transient mirror selfie stored inside `Paths.cache/haki-poster-cache/`
 * (or falls back to `deletePersistedMediaFile` for legacy URIs). Never touches external URIs.
 */
export function deleteCacheMediaFile(uri: string | null | undefined): boolean {
  if (!uri || uri.trim().length === 0) return false;
  try {
    const { Directory, File, Paths } = getFileSystem();
    const cacheDirUri = new Directory(Paths.cache, POSTER_CACHE_SUBDIR).uri;
    if (isManagedMediaUri(uri, cacheDirUri)) {
      const target = new File(uri);
      if (target.exists) {
        target.delete();
        return true;
      }
      return false;
    }
  } catch {
    // Fall through to managed document check
  }
  return deletePersistedMediaFile(uri);
}

registerAvatarCleanupHandler((oldUri) => {
  deletePersistedMediaFile(oldUri);
});

async function copyImageToPersistentStorage(
  sourceUri: string,
  prefix: 'avatar' | 'selfie'
): Promise<string> {
  const { File } = getFileSystem();
  const dir = getPersistentMediaDir();
  const ext = sanitizeFileExtension(sourceUri, '.jpg');
  const destName = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}${ext}`;
  const sourceFile = new File(sourceUri);
  const destFile = new File(dir, destName);
  await sourceFile.copy(destFile, { overwrite: true });
  return destFile.uri;
}

async function copyImageToPosterCache(
  sourceUri: string,
  prefix: 'selfie'
): Promise<string> {
  const { File } = getFileSystem();
  const dir = getPosterCacheDir();
  const ext = sanitizeFileExtension(sourceUri, '.jpg');
  const destName = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}${ext}`;
  const sourceFile = new File(sourceUri);
  const destFile = new File(dir, destName);
  await sourceFile.copy(destFile, { overwrite: true });
  return destFile.uri;
}

async function ensureMediaLibraryPermission(): Promise<boolean> {
  const ImagePicker = getImagePicker();
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  return perm.granted || perm.accessPrivileges === 'limited';
}

/**
 * Picks a 1:1 profile avatar image, copies it into persistent app document storage
 * (`Paths.document/haki-media/`), and removes the previous managed avatar file if provided.
 */
export async function pickAvatarImage(options?: {
  readonly previousAvatarUri?: string | null;
}): Promise<PickedMediaResult> {
  try {
    const granted = await ensureMediaLibraryPermission();
    if (!granted) {
      return {
        status: 'permission_denied',
        uri: null,
        message: 'Photo library permission is required to choose a profile photo.',
      };
    }

    const ImagePicker = getImagePicker();
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
      selectionLimit: 1,
    });

    if (result.canceled || !result.assets || result.assets.length === 0) {
      return { status: 'cancelled', uri: null };
    }

    const asset = result.assets[0]!;
    const persistentUri = await copyImageToPersistentStorage(asset.uri, 'avatar');

    if (
      options?.previousAvatarUri &&
      options.previousAvatarUri !== persistentUri
    ) {
      deletePersistedMediaFile(options.previousAvatarUri);
    }

    return {
      status: 'picked',
      uri: persistentUri,
      width: asset.width,
      height: asset.height,
    };
  } catch (err) {
    return {
      status: 'failed',
      uri: null,
      message: err instanceof Error ? err.message : 'Unable to select avatar image.',
    };
  }
}

/**
 * Picks a 3:4 portrait mirror selfie / physique progress photo and copies it into
 * transient `Paths.cache/haki-poster-cache/` storage so unexported picks never leak
 * into persistent document storage (ENG-007).
 */
export async function pickMirrorSelfieImage(): Promise<PickedMediaResult> {
  try {
    const granted = await ensureMediaLibraryPermission();
    if (!granted) {
      return {
        status: 'permission_denied',
        uri: null,
        message: 'Photo library permission is required to import a progress photo.',
      };
    }

    const ImagePicker = getImagePicker();
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [3, 4],
      quality: 0.85,
      selectionLimit: 1,
    });

    if (result.canceled || !result.assets || result.assets.length === 0) {
      return { status: 'cancelled', uri: null };
    }

    const asset = result.assets[0]!;
    const cachedUri = await copyImageToPosterCache(asset.uri, 'selfie');

    return {
      status: 'picked',
      uri: cachedUri,
      width: asset.width,
      height: asset.height,
    };
  } catch (err) {
    return {
      status: 'failed',
      uri: null,
      message: err instanceof Error ? err.message : 'Unable to select progress photo.',
    };
  }
}

/**
 * Opens the native document picker for `.csv`, `.txt`, `.json`, and `.haki` import files
 * and reads their UTF-8 text payload cleanly via `expo-file-system`.
 */
export async function pickImportDocument(): Promise<PickedImportDocumentResult> {
  try {
    const DocumentPicker = getDocumentPicker();
    const result = await DocumentPicker.getDocumentAsync({
      type: ['*/*'],
      copyToCacheDirectory: true,
      multiple: false,
    });

    if (result.canceled || !result.assets || result.assets.length === 0) {
      return {
        status: 'cancelled',
        name: null,
        uri: null,
        mimeType: null,
        text: null,
      };
    }

    const asset = result.assets[0]!;
    const lowerName = asset.name.toLowerCase();
    const isAllowedExt = ALLOWED_IMPORT_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    const isTextLikeMime =
      typeof asset.mimeType === 'string' &&
      (asset.mimeType.startsWith('text/') || asset.mimeType === 'application/json');
    const isAllowedOctetStream =
      asset.mimeType === 'application/octet-stream' && isAllowedExt;

    if (!isAllowedExt && !isTextLikeMime && !isAllowedOctetStream) {
      return {
        status: 'unsupported_format',
        name: asset.name,
        uri: asset.uri,
        mimeType: asset.mimeType ?? null,
        text: null,
        message: 'Unsupported file type. Choose a .haki, .json, .csv, or .txt file.',
      };
    }

    if (typeof asset.size === 'number' && asset.size > MAX_IMPORT_BYTES) {
      return {
        status: 'failed',
        name: asset.name,
        uri: asset.uri,
        mimeType: asset.mimeType ?? null,
        text: null,
        message: 'Selected file exceeds the 15 MB safety limit.',
      };
    }

    const { File } = getFileSystem();
    const file = new File(asset.uri);
    if (typeof file.size === 'number' && file.size > MAX_IMPORT_BYTES) {
      return {
        status: 'failed',
        name: asset.name,
        uri: asset.uri,
        mimeType: asset.mimeType ?? null,
        text: null,
        message: 'Selected file exceeds the 15 MB safety limit.',
      };
    }

    const text = await file.text();

    return {
      status: 'picked',
      name: asset.name,
      uri: asset.uri,
      mimeType: asset.mimeType ?? null,
      text,
    };
  } catch (err) {
    return {
      status: 'failed',
      name: null,
      uri: null,
      mimeType: null,
      text: null,
      message: err instanceof Error ? err.message : 'Failed to read selected document.',
    };
  }
}

/**
 * Writes UTF-8 text (e.g. `.haki` JSON vault, CSV workout export, or summary) to `Paths.cache`
 * and opens the native OS share sheet via `expo-sharing`.
 */
export async function shareTextFile(params: {
  readonly fileName: string;
  readonly content: string;
  readonly mimeType?: string;
  readonly dialogTitle?: string;
  readonly uti?: string;
}): Promise<ShareFileResult> {
  try {
    const Sharing = getSharing();
    const { File, Paths } = getFileSystem();
    const available = await Sharing.isAvailableAsync();
    if (!available) {
      return {
        status: 'unavailable',
        uri: null,
        message: 'Native sharing is unavailable on this device.',
      };
    }

    const safeName = sanitizeFileName(params.fileName, 'haki-export.txt');
    const tempFile = new File(Paths.cache, safeName);
    if (!tempFile.exists) {
      tempFile.create({ intermediates: true, overwrite: true });
    }
    await tempFile.write(params.content, { encoding: 'utf8' });

    await Sharing.shareAsync(tempFile.uri, {
      mimeType: params.mimeType ?? 'text/plain',
      dialogTitle: params.dialogTitle ?? `Share ${safeName}`,
      UTI: params.uti,
    });

    return {
      status: 'shared',
      uri: tempFile.uri,
      message: `Shared ${safeName}.`,
    };
  } catch (err) {
    return {
      status: 'failed',
      uri: null,
      message: err instanceof Error ? err.message : 'Unable to share file.',
    };
  }
}

/**
 * Shares an existing local image file (e.g. rendered PR / session card) via the native OS share sheet.
 */
export async function shareImageFile(params: {
  readonly uri: string;
  readonly mimeType?: string;
  readonly dialogTitle?: string;
  readonly uti?: string;
}): Promise<ShareFileResult> {
  try {
    const Sharing = getSharing();
    const { File } = getFileSystem();
    const available = await Sharing.isAvailableAsync();
    if (!available) {
      return {
        status: 'unavailable',
        uri: null,
        message: 'Native sharing is unavailable on this device.',
      };
    }

    const target = new File(params.uri);
    if (!target.exists) {
      return {
        status: 'failed',
        uri: null,
        message: 'Image file not found on device.',
      };
    }

    await Sharing.shareAsync(target.uri, {
      mimeType: params.mimeType ?? 'image/png',
      dialogTitle: params.dialogTitle ?? 'Share HAKI Image',
      UTI: params.uti ?? 'public.png',
    });

    return {
      status: 'shared',
      uri: target.uri,
      message: 'Image shared.',
    };
  } catch (err) {
    return {
      status: 'failed',
      uri: null,
      message: err instanceof Error ? err.message : 'Unable to share image.',
    };
  }
}

/**
 * Saves an exported local PNG file directly to the device photo gallery via `expo-media-library`
 * requesting photo-only write access (Android 13+ scoped photos).
 */
export async function saveImageToGallery(uri: string): Promise<SaveGalleryResult> {
  try {
    const { File } = getFileSystem();
    const target = new File(uri);
    if (!target.exists) {
      return {
        status: 'failed',
        assetUri: null,
        message: 'Rendered poster file not found on device.',
      };
    }

    const MediaLibrary = getMediaLibrary();
    const perm = await MediaLibrary.requestPermissionsAsync(true, ['photo']);
    if (!perm.granted && perm.accessPrivileges !== 'limited') {
      return {
        status: 'permission_denied',
        assetUri: null,
        message: 'Photo permission is required to save posters to your gallery.',
      };
    }

    const asset = await MediaLibrary.createAssetAsync(target.uri);
    return {
      status: 'saved',
      assetUri: asset?.uri ?? target.uri,
      message: 'Saved to Photos.',
    };
  } catch (err) {
    return {
      status: 'failed',
      assetUri: null,
      message: err instanceof Error ? err.message : 'Unable to save image to gallery.',
    };
  }
}

/**
 * Removes older temporary exported poster PNGs from `Paths.cache/haki-poster-exports/`
 * keeping only the latest file so repeated exports never accumulate stale cache files.
 */
export function writeFreshPosterPng(baseSlug: string, pngBytes: Uint8Array): string {
  const { Directory, File, Paths } = getFileSystem();
  const exportDir = new Directory(Paths.cache, 'haki-poster-exports');
  if (!exportDir.exists) {
    exportDir.create({ intermediates: true, idempotent: true });
  } else {
    try {
      const existing = exportDir.list();
      for (const entry of existing) {
        if (entry instanceof File && entry.name.endsWith('.png')) {
          try {
            entry.delete();
          } catch {
            // Ignore locked file
          }
        }
      }
    } catch {
      // Ignore directory enumeration failure
    }
  }

  const safeBase = sanitizeFileName(baseSlug.replace(/\.png$/i, ''), 'haki-poster');
  const uniqueName = `${safeBase}-${Date.now()}.png`;
  const outFile = new File(exportDir, uniqueName);
  outFile.create({ intermediates: true, overwrite: true });
  outFile.write(pngBytes);
  return outFile.uri;
}

