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

import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { registerAvatarCleanupHandler } from '../state/preferencesStore';

const PERSISTENT_MEDIA_SUBDIR = 'haki-media';
const ALLOWED_IMPORT_EXTENSIONS = ['.csv', '.txt', '.json', '.haki'] as const;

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

function getPersistentMediaDir(): Directory {
  const dir = new Directory(Paths.document, PERSISTENT_MEDIA_SUBDIR);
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

function isManagedMediaUri(uri: string): boolean {
  try {
    const mediaDir = new Directory(Paths.document, PERSISTENT_MEDIA_SUBDIR);
    const normalizedDir = mediaDir.uri.endsWith('/') ? mediaDir.uri : `${mediaDir.uri}/`;
    return uri.startsWith(normalizedDir);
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

registerAvatarCleanupHandler((oldUri) => {
  deletePersistedMediaFile(oldUri);
});

async function copyImageToPersistentStorage(
  sourceUri: string,
  prefix: 'avatar' | 'selfie'
): Promise<string> {
  const dir = getPersistentMediaDir();
  const ext = sanitizeFileExtension(sourceUri, '.jpg');
  const destName = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}${ext}`;
  const sourceFile = new File(sourceUri);
  const destFile = new File(dir, destName);
  await sourceFile.copy(destFile, { overwrite: true });
  return destFile.uri;
}

async function ensureMediaLibraryPermission(): Promise<boolean> {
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
 * Picks a 3:4 portrait mirror selfie / physique progress photo and copies it into persistent
 * app document storage so it survives OS cache eviction.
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
    const persistentUri = await copyImageToPersistentStorage(asset.uri, 'selfie');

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
      (asset.mimeType.startsWith('text/') ||
        asset.mimeType === 'application/json' ||
        asset.mimeType === 'application/octet-stream');

    if (!isAllowedExt && !isTextLikeMime) {
      return {
        status: 'unsupported_format',
        name: asset.name,
        uri: asset.uri,
        mimeType: asset.mimeType ?? null,
        text: null,
        message: 'Unsupported file type. Choose a .haki, .json, .csv, or .txt file.',
      };
    }

    const file = new File(asset.uri);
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
