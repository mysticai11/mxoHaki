export type ExportResultStatus = 'written' | 'cancelled' | 'unsupported' | 'failed';

export interface ExportResult<T = unknown> {
  readonly status: ExportResultStatus;
  readonly message: string;
  readonly uri?: string | null;
  readonly data?: T;
}

export function triggerWebBlobDownload(
  fileName: string,
  content: string,
  mimeType: string
): ExportResult {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') {
    return {
      status: 'unsupported',
      message: 'File download is unsupported in this browser context.',
    };
  }
  let objectUrl: string | null = null;
  try {
    const blob = new Blob([content], { type: mimeType });
    objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = fileName;
    link.style.display = 'none';
    document.body?.appendChild(link);
    link.click();
    link.remove();
    return {
      status: 'written',
      message: `Downloaded ${fileName}.`,
      uri: fileName,
    };
  } catch (err) {
    return {
      status: 'failed',
      message: err instanceof Error ? err.message : 'Browser download failed.',
    };
  } finally {
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
    }
  }
}

export function triggerWebFileBlobDownload(fileName: string, blob: Blob): ExportResult {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return {
      status: 'unsupported',
      message: 'File download is unsupported in this browser context.',
    };
  }
  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = fileName;
    link.style.display = 'none';
    document.body?.appendChild(link);
    link.click();
    link.remove();
    return {
      status: 'written',
      message: `Downloaded ${fileName}.`,
      uri: fileName,
    };
  } catch (err) {
    return {
      status: 'failed',
      message: err instanceof Error ? err.message : 'Browser download failed.',
    };
  } finally {
    if (objectUrl) {
      const urlToRevoke = objectUrl;
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(urlToRevoke);
        } catch {
          // ignore
        }
      }, 1500);
    }
  }
}

