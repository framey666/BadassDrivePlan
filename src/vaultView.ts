import type { DriveLocation, VaultMeta } from './crypto/vault';
import { MIN_PASSPHRASE } from './crypto/vault';
import { formatGridRef } from './maps/gridref';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface VaultState {
  loaded: boolean; meta: VaultMeta | null; unlocked: boolean;
  locations: Record<string, DriveLocation>; message: string; error: string; unlockMs: number | null; busy: boolean;
  lastBackup: string | null; today: string;
  ownMap: string | null; picking: string | null;
}

/** Backup reminder: never exported, or more than 14 days ago. */
export function backupOverdue(lastBackup: string | null, today: string): boolean {
  if (!lastBackup) return true;
  return (Date.parse(today) - Date.parse(lastBackup)) / 86_400_000 > 14;
}

type TextKey = Exclude<keyof DriveLocation, 'pos'>;
const FIELDS: Array<[TextKey, string, string]> = [
  ['name', 'Drive name', 'text'], ['grid_ref', 'Grid reference or coordinates', 'text'],
  ['pegs', 'Pegs', 'textarea'], ['pens', 'Release pen sites', 'textarea'], ['notes', 'Notes', 'textarea'],
];

const msg = (v: VaultState) => `${v.error ? `<p class="fail" role="alert" data-testid="vault-error">${esc(v.error)}</p>` : ''}${v.message ? `<p class="okline" role="status" data-testid="vault-message">${esc(v.message)}</p>` : ''}`;

export function vaultHTML(v: VaultState, drives: Array<{ id: string; cover: string }>): string {
  if (!v.loaded) return '<section class="card"><p class="muted">Opening vault…</p></section>';
  if (!v.meta) return `${msg(v)}
  <section class="card" data-testid="vault-setup">
    <h2>Protect drive locations</h2>
    <p class="small">Optional: you can plan the day without this. Use it when you want to name your drives, place them on your own map and keep those details private on this phone.</p>
    <ol class="steps small"><li>Choose a passphrase (12 characters or more; four unrelated words works well).</li><li>Load your own map: a file made on a computer, see the README.</li><li>Tap each drive on the map to place it.</li></ol>
    <p class="small">Names, grid references, pegs, pen sites and notes are encrypted with the passphrase. Counts and weather stay readable so planning works while locked.</p>
    <p class="warn-text small"><strong>No recovery.</strong> If you forget the passphrase, the location details are lost. Export a backup after setting up.</p>
    <form id="vault-setup-form" class="form one">
      <label>Passphrase (at least ${MIN_PASSPHRASE} characters) <input type="password" name="p1" autocomplete="new-password" minlength="${MIN_PASSPHRASE}" required></label>
      <label>Repeat passphrase <input type="password" name="p2" autocomplete="new-password" required></label>
      <p class="small muted" id="strength" aria-live="polite">Tip: four or more unrelated words is strong and easy to type.</p>
      <button type="button" class="primary-btn" data-act="vault-create" ${v.busy ? 'disabled' : ''}>${v.busy ? 'Creating…' : 'Create vault'}</button>
    </form>
  </section>`;
  if (!v.unlocked) return `${msg(v)}
  <section class="card" data-testid="vault-locked">
    <h2>Locations locked</h2>
    <form id="vault-unlock-form" class="form one">
      <label>Passphrase <input type="password" name="p" autocomplete="current-password" required></label>
      <button type="button" class="primary-btn" data-act="vault-unlock" ${v.busy ? 'disabled' : ''}>${v.busy ? 'Unlocking…' : 'Unlock'}</button>
    </form>
    <p class="muted small">Locks again after 5 minutes idle or when the app is put away.</p>
  </section>
  ${importHTML()}`;
  const overdue = backupOverdue(v.lastBackup, v.today) && Object.keys(v.locations).length > 0;
  return `${msg(v)}
  ${overdue ? `<p class="fail" data-testid="backup-nag">${v.lastBackup ? `No backup for over 14 days (last ${esc(v.lastBackup)}).` : 'No backup yet.'} With no recovery, export one now.</p>` : ''}
  <section class="card" data-testid="vault-unlocked">
    <div class="calhead"><h2>Drive locations</h2><button type="button" class="nav wide" data-act="vault-lock">Lock</button></div>
    ${v.unlockMs !== null ? `<p class="muted small" data-testid="unlock-time">Unlocked in ${(v.unlockMs / 1000).toFixed(1)} s (600,000 PBKDF2 rounds).</p>` : ''}
    <div class="field gap">
      ${v.picking ? `<p class="okline" data-testid="pick-note">Tap the map where ${esc(v.picking)} is. <button type="button" class="linkbtn" data-act="vault-pick-cancel">Cancel</button></p>` : ''}
      <div class="mapslot" data-map-slot></div>
      <p class="small muted">${v.ownMap ? `Map: ${esc(v.ownMap)} (yours, encrypted on this phone).` : 'Map: the public sample area. Import your own map below to place drives on your ground.'}</p>
    </div>
    ${drives.map((d) => {
      const l = v.locations[d.id];
      const pos = l?.pos ? formatGridRef(l.pos, 8) : '';
      return `<details class="locdrive" ${v.picking === d.id ? 'open' : ''}><summary><span>${d.id}</span> <span class="muted">${l?.name ? esc(l.name) : d.cover}</span>${pos ? ' <span class="pct">· on map</span>' : ''}</summary>
        <div class="posrow"><span class="small" data-testid="pos-${d.id}">${pos ? `On map at ${pos}` : 'Not placed on the map yet'}</span>
          <button type="button" class="ghost-btn" data-act="vault-pick" data-id="${d.id}">${pos ? 'Move on map' : 'Set on map'}</button></div>
        <form class="form one" data-loc="${d.id}">
          ${FIELDS.map(([k, label, type]) => type === 'textarea'
            ? `<label>${label} <textarea name="${k}" rows="2" maxlength="2000">${esc(l?.[k] ?? '')}</textarea></label>`
            : `<label>${label} <input type="text" name="${k}" value="${esc(l?.[k] ?? '')}" maxlength="200" autocomplete="off"></label>`).join('')}
          <button type="button" class="primary-btn" data-act="vault-save" data-id="${d.id}">Save ${d.id}</button>
        </form></details>`;
    }).join('')}
  </section>
  <section class="card" data-testid="map-import">
    <h2>Your map</h2>
    ${v.ownMap ? `<p class="small">Using <strong>${esc(v.ownMap)}</strong>.</p><button type="button" class="ghost-btn" data-act="vault-map-remove">Remove my map</button>` : `<p class="small">Make an encrypted map pack of your ground on a computer with <code>scripts/make_map_pack.py</code> (Ordnance Survey open data), then import it here. It is re-encrypted with your vault passphrase and never leaves this phone.</p>`}
    <form id="vault-map-form" class="form one">
      <label>Map pack file (.dpmap) <input type="file" name="file" accept=".dpmap,application/json"></label>
      <label>Map pack passphrase <input type="password" name="p" autocomplete="off"></label>
      <button type="button" class="primary-btn" data-act="vault-map-import">${v.ownMap ? 'Replace map' : 'Import map'}</button>
    </form>
  </section>
  <section class="card">
    <h2>Backup</h2>
    <p class="small">The backup file stays encrypted. You need the same passphrase to restore it.</p>
    <button type="button" class="primary-btn" data-act="vault-export">Export encrypted backup</button>
  </section>`;
}

function importHTML(): string {
  return `<section class="card">
    <h2>Restore from backup</h2>
    <p class="small warn-text">Replaces the locations on this phone.</p>
    <form id="vault-import-form" class="form one">
      <label>Backup file <input type="file" name="file" accept="application/json,.json"></label>
      <label>Backup passphrase <input type="password" name="p" autocomplete="current-password"></label>
      <button type="button" class="primary-btn" data-act="vault-import">Restore</button>
    </form>
  </section>`;
}
