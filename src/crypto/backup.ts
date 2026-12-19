import { unlockVault, type Sealed, type VaultMeta } from './vault';

/** Backup file: already-sealed records plus vault metadata. Useless without the passphrase. */
export interface Backup { format: 'drive-planner-vault-backup'; v: 1; exported: string; meta: VaultMeta; records: Record<string, Sealed> }

export function makeBackup(meta: VaultMeta, records: Record<string, Sealed>, today: string): Backup {
  return { format: 'drive-planner-vault-backup', v: 1, exported: today, meta, records };
}

/** Parses and verifies a backup against the passphrase before anything is replaced. */
export async function verifyBackup(text: string, passphrase: string): Promise<Backup> {
  let b: Backup;
  try { b = JSON.parse(text) as Backup; } catch { throw new Error('Not a Drive Planner backup file'); }
  if (b?.format !== 'drive-planner-vault-backup' || b.v !== 1 || !b.meta?.params || typeof b.records !== 'object') throw new Error('Not a Drive Planner backup file');
  await unlockVault(passphrase, b.meta); // throws WrongPassphrase
  return b;
}
