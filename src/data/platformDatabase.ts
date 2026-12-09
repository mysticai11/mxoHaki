import { VaultRepository } from './vaultRepository';
import {
  cancelPendingPersistenceAndWipe,
  createWebMemoryDatabase,
} from './webMemoryDatabase';

export { createWebMemoryDatabase };

export const WEB_VAULT_STORAGE_KEY = 'haki_v2_web_vault_db_v1';

let cachedRepoPromise: Promise<VaultRepository> | null = null;

export function resetPlatformVaultRepositoryCache(): void {
  cachedRepoPromise = null;
}

export function wipePlatformVaultStorage(): void {
  cancelPendingPersistenceAndWipe(WEB_VAULT_STORAGE_KEY);
  cachedRepoPromise = null;
}

export function getPlatformVaultRepository(): Promise<VaultRepository> {
  if (!cachedRepoPromise) {
    cachedRepoPromise = Promise.resolve(
      new VaultRepository(createWebMemoryDatabase(WEB_VAULT_STORAGE_KEY))
    );
  }
  return cachedRepoPromise;
}
