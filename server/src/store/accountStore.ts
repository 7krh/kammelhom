import fs from 'node:fs';
import path from 'node:path';
import { dataDir as defaultDataDir } from '../config.js';

export const VALID_VOICE_ACTORS = [
  'Turki',
  'Majeed',
  'Ahmad',
  'Faisal',
  'Anod',
  'Abeer',
  'Sarah',
  'Soad',
] as const;

export type VoiceActorId = (typeof VALID_VOICE_ACTORS)[number];

export interface UserPreferences {
  voiceActor: VoiceActorId;
  sfxEnabled: boolean;
  voiceEnabled: boolean;
  defaultRuleMode: 'qayd' | 'guided';
  defaultTurnTimeoutSec: 0 | 10 | 15 | 30;
  /** Preference: `Bidding predetermination` (`تحديد شراء مسبق`) */
  biddingPredetermination?: boolean;
  /** Preference: `Sawa Confirmation` (`تأكيد السوا`) */
  sawaConfirmation?: boolean;
}

export interface UserAccount {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  stats: {
    played: number;
    wins: number;
    losses: number;
  };
  preferences: UserPreferences;
  /** Set once the early-bid default became ON; accounts without it still carry the old OFF default. */
  earlyBidDefaultOn?: true;
  createdAt: number;
  lastSeenAt: number;
}

const DEFAULT_PREFERENCES: UserPreferences = {
  voiceActor: 'Turki',
  sfxEnabled: true,
  voiceEnabled: true,
  defaultRuleMode: 'qayd',
  defaultTurnTimeoutSec: 15,
  biddingPredetermination: true,
  sawaConfirmation: true,
};

export function isValidVoiceActor(v: unknown): v is VoiceActorId {
  return typeof v === 'string' && (VALID_VOICE_ACTORS as readonly string[]).includes(v);
}

function isValidTimeout(v: unknown): v is 0 | 10 | 15 | 30 {
  return v === 0 || v === 10 || v === 15 || v === 30;
}

/** Accounts that never finished a match are forgotten once their session has expired. */
const GUEST_KEPT_MS = 31 * 86_400_000;

export class AccountStore {
  private accounts = new Map<string, UserAccount>();
  private filePath: string | null = null;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(dataDir?: string) {
    const resolvedDir =
      dataDir ?? defaultDataDir;

    try {
      fs.mkdirSync(resolvedDir, { recursive: true });
      this.filePath = path.join(resolvedDir, 'accounts.json');
      this.loadFromDisk();
    } catch {
      // Fallback to in-memory store if container filesystem is read-only
      this.filePath = null;
    }
  }

  private loadFromDisk(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return;
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, UserAccount>;
      for (const [id, acc] of Object.entries(parsed)) {
        if (acc && typeof acc.userId === 'string') {
          this.accounts.set(id, {
            ...acc,
            earlyBidDefaultOn: true,
            preferences: {
              ...DEFAULT_PREFERENCES,
              ...(acc.preferences ?? {}),
              voiceActor: isValidVoiceActor(acc.preferences?.voiceActor)
                ? acc.preferences.voiceActor
                : DEFAULT_PREFERENCES.voiceActor,
              defaultTurnTimeoutSec: isValidTimeout(acc.preferences?.defaultTurnTimeoutSec)
                ? acc.preferences.defaultTurnTimeoutSec
                : DEFAULT_PREFERENCES.defaultTurnTimeoutSec,
              ...(acc.earlyBidDefaultOn ? {} : { biddingPredetermination: true }),
            },
            stats: {
              played: Number(acc.stats?.played) || 0,
              wins: Number(acc.stats?.wins) || 0,
              losses: Number(acc.stats?.losses) || 0,
            },
          });
        }
      }
    } catch (err) {
      // Never overwrite a file we could not read: it may still be repaired by hand
      const kept = `${this.filePath}.corrupt-${Date.now()}`;
      console.error(`[accounts] could not read the accounts file, kept as ${kept}`, err);
      fs.renameSync(this.filePath, kept);
      this.accounts.clear();
    }
  }

  /** Saves soon: many changes in a few seconds become one write. */
  private persist(): void {
    this.saveTimer ??= setTimeout(() => this.flush(), 3000).unref();
  }

  /** Writes to disk now. Called on shutdown too. */
  flush(): void {
    if (!this.saveTimer) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.filePath) return;
    const forgotten = Date.now() - GUEST_KEPT_MS;
    try {
      const obj: Record<string, UserAccount> = {};
      for (const [k, v] of this.accounts.entries()) {
        if (v.stats.played === 0 && v.lastSeenAt < forgotten) this.accounts.delete(k);
        else obj[k] = v;
      }
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      console.error('[accounts] could not save', err);
    }
  }

  public syncAccount(params: {
    userId: string;
    displayName: string;
    avatarUrl?: string;
  }): UserAccount {
    const cleanId = params.userId.trim().slice(0, 64);
    const cleanName = (params.displayName || 'لاعب').trim().slice(0, 32) || 'لاعب';
    const now = Date.now();
    const existing = this.accounts.get(cleanId);

    if (existing) {
      existing.displayName = cleanName;
      if (params.avatarUrl !== undefined) {
        existing.avatarUrl = params.avatarUrl || undefined;
      }
      existing.lastSeenAt = now;
      this.persist();
      return existing;
    }

    const created: UserAccount = {
      userId: cleanId,
      displayName: cleanName,
      avatarUrl: params.avatarUrl || undefined,
      stats: { played: 0, wins: 0, losses: 0 },
      preferences: { ...DEFAULT_PREFERENCES },
      earlyBidDefaultOn: true,
      createdAt: now,
      lastSeenAt: now,
    };
    this.accounts.set(cleanId, created);
    this.persist();
    return created;
  }

  public getAccount(userId: string): UserAccount | undefined {
    return this.accounts.get(userId);
  }

  public updatePreferences(
    userId: string,
    patch: Partial<UserPreferences>
  ): UserAccount | undefined {
    const acc = this.accounts.get(userId);
    if (!acc) return undefined;

    if (isValidVoiceActor(patch.voiceActor)) {
      acc.preferences.voiceActor = patch.voiceActor;
    }
    if (typeof patch.sfxEnabled === 'boolean') {
      acc.preferences.sfxEnabled = patch.sfxEnabled;
    }
    if (typeof patch.voiceEnabled === 'boolean') {
      acc.preferences.voiceEnabled = patch.voiceEnabled;
    }
    if (patch.defaultRuleMode === 'qayd' || patch.defaultRuleMode === 'guided') {
      acc.preferences.defaultRuleMode = patch.defaultRuleMode;
    }
    if (isValidTimeout(patch.defaultTurnTimeoutSec)) {
      acc.preferences.defaultTurnTimeoutSec = patch.defaultTurnTimeoutSec;
    }
    if (typeof patch.biddingPredetermination === 'boolean') {
      acc.preferences.biddingPredetermination = patch.biddingPredetermination;
    }
    if (typeof patch.sawaConfirmation === 'boolean') {
      acc.preferences.sawaConfirmation = patch.sawaConfirmation;
    }

    acc.lastSeenAt = Date.now();
    this.persist();
    return acc;
  }

  public recordMatchResult(userId: string, won: boolean): void {
    const acc = this.accounts.get(userId);
    if (!acc) return;
    acc.stats.played += 1;
    if (won) acc.stats.wins += 1;
    else acc.stats.losses += 1;
    acc.lastSeenAt = Date.now();
    this.persist();
  }
}
