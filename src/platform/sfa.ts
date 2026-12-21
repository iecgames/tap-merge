// Interstitial ("SFA") rules of the studio's Unity Services module as Sand Jam ships them
// (_BaseBehaviour.GetShowFullAdsTimeCondition / GetShowFullAdsCondition, ServicesController, PopupLevelWin).
// Pure functions without imports, so test/sfa.test.mjs can run them in Node.

/** Remote Config MTK_SFA_Parameters (Sand Jam: SWCP_SFA_Parameters); same field names and defaults. */
export interface SfaParams {
  MinPlayTimeSec: number;
  TimeCooldownSfa1: number;
  TimeCooldownSfaAfterRa1: number;
  AppOpenSfa: boolean;
  IntervalWinSfa: number;
  StartingSFAWinRequirementsByDays: Record<string, number>;
  ABVersion: string;
}

export const SFA_DEFAULTS: SfaParams = {
  MinPlayTimeSec: 2400,
  TimeCooldownSfa1: 120,
  TimeCooldownSfaAfterRa1: 120,
  AppOpenSfa: false,
  IntervalWinSfa: -1,
  StartingSFAWinRequirementsByDays: {},
  ABVersion: "Default",
};

/** The Remote Config value over the defaults; an empty or broken value keeps the defaults. */
export function parseSfa(json: string): SfaParams {
  if (!json) return { ...SFA_DEFAULTS };
  try { return { ...SFA_DEFAULTS, ...JSON.parse(json) }; } catch { return { ...SFA_DEFAULTS }; }
}

export interface SfaState {
  /** Lifetime foreground play time. */
  playSec: number;
  /** Seconds since launch now, and when the last inter / rewarded closed this session (-1 = none yet). */
  nowSec: number;
  lastInterSec: number;
  lastRewardSec: number;
  interLoaded: boolean;
  winsToday: number;
  /** Days since the first launch (0 on the first day). */
  lifetimeDay: number;
}

/** GetShowFullAdsTimeCondition: lifetime play time, the after-reward and between-inter cooldowns, an inter loaded. */
export function timeOk(p: SfaParams, s: SfaState): boolean {
  if (s.playSec < p.MinPlayTimeSec) return false;
  if (s.lastRewardSec >= 0 && s.nowSec - s.lastRewardSec <= p.TimeCooldownSfaAfterRa1) return false;
  if (s.lastInterSec >= 0 && s.nowSec - s.lastInterSec < p.TimeCooldownSfa1) return false;
  return s.interLoaded;
}

/** The inter at the end of a level: forced every IntervalWinSfa wins, else the time check plus today's win requirement. */
export function winInter(p: SfaParams, s: SfaState): boolean {
  if (p.IntervalWinSfa > 0 && s.winsToday % p.IntervalWinSfa === 0) return true;
  const need = p.StartingSFAWinRequirementsByDays[String(s.lifetimeDay)] ?? 0;
  return timeOk(p, s) && s.winsToday >= need;
}

/** The inter on the first screen after launch: only with AppOpenSfa, past level 1. */
export function openInter(p: SfaParams, s: SfaState, level: number): boolean {
  return p.AppOpenSfa && level > 1 && timeOk(p, s);
}
