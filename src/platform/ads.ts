// When ads show, ported from the studio's Unity Services module as Sand Jam ships it (ServicesController,
// _BaseBehaviour.GetShowFullAdsCondition, AdsController, PopupLevelWin):
//
// Interstitial ("SFA") at the end of a level, when the player taps the "Boss defeated!" button (Sand Jam: Win > Next),
// only if all of these hold (defaults; Remote Config key MTK_SFA_Parameters overrides them, same field names):
//   - lifetime foreground play time >= MinPlayTimeSec (2400 s);
//   - no rewarded ad in the last TimeCooldownSfaAfterRa1 s (120) this session;
//   - no interstitial in the last TimeCooldownSfa1 s (120) this session;
//   - an interstitial is loaded;
//   - wins today >= StartingSFAWinRequirementsByDays[lifetime day] (none by default).
// IntervalWinSfa > 0 forces one every N wins of the day regardless of time and cooldowns.
// AppOpenSfa (off) adds one when the app opens past level 1, with the same time rules.
// Cooldowns restart with every launch, as in Sand Jam (Time.realtimeSinceStartup).
// A rewarded ad starts the inter cooldown too (isResetInterCD) and the after-reward one.
//
// Banner: bottom, white, only on the play screen with nothing over it (Sand Jam: ScreenInGame with no popup);
// hidden behind dialogs and the Shop / Merge / Collection screens. Once shown, its strip stays reserved at the
// bottom of the page (also while hidden), so the game never sits under it and never jumps.
//
// Events (Firebase + Facebook): show_full_ad, sfa_position, show_reward_ad, sra_position, reward_N (5 ... 95),
// ad_not_ready; the plugin adds the ad revenue events (rev_*_ad, rev_all_ad, ad_impression) and Adjust revenue.
import { ownsPack } from "../game/iap.ts";
import { Native, onNative, type EventParams, type NativeAds } from "./native.ts";
import { SFA_DEFAULTS, openInter, parseSfa, winInter, type SfaParams, type SfaState } from "./sfa.ts";

/** Kept between launches (Sand Jam: PlayerData / PlayerSecret). */
interface Saved {
  playSec: number;
  countShowSFA: number;
  countShowSRA: number;
  firstDay: number;
  winDay: number;
  winsToday: number;
}

const KEY = "mtk.ads";
const day = () => { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000); };

function loadSaved(): Saved {
  const base: Saved = { playSec: 0, countShowSFA: 0, countShowSRA: 0, firstDay: day(), winDay: day(), winsToday: 0 };
  try { return { ...base, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return base; }
}

/** The game's current level, from its own save (the game's state is not global). */
function gameLevel(): number {
  // keycap.v1: stage 1 / 2 (the 1-key and 2-key core, each ends in a boss fight), loop = rounds of both done.
  try { const o = JSON.parse(localStorage.getItem("keycap.v1") || "{}"); return (Number(o.loop) || 0) * 2 + (Number(o.stage) || 1); } catch { return 1; }
}

export function logEvent(name: string, params: EventParams = {}, value = 1) {
  void Native.logEvent({ name, value, params }).catch(() => {});
}

export class AdPolicy {
  private p: SfaParams = { ...SFA_DEFAULTS };
  private s = loadSaved();
  /** Session clocks in seconds since launch; -1 = none yet this session. */
  private lastInter = -1;
  private lastReward = -1;
  private bannerOn = false;

  private ads: NativeAds;

  constructor(ads: NativeAds) {
    this.ads = ads;
    if (this.s.firstDay > day()) this.s.firstDay = day();
    // Lifetime play time: one second per second in the foreground, not counting ads (GameController COUNT_ONE_SEC).
    setInterval(() => {
      if (document.visibilityState === "visible" && !this.ads.showing) { this.s.playSec++; if (this.s.playSec % 10 === 0) this.save(); }
    }, 1000);
    document.addEventListener("visibilitychange", () => this.save());
    // Read again once listening: a fetch that finished before the listener was added is not missed.
    void onNative("remoteConfig", () => this.readRemote()).then(() => this.readRemote());
    this.readRemote();
  }

  private save() { try { localStorage.setItem(KEY, JSON.stringify(this.s)); } catch { /* storage full */ } }

  private readRemote() {
    Native.getRemoteString({}).then(({ value }) => { if (value) this.p = parseSfa(value); }, () => {});
  }

  private now() { return performance.now() / 1000; }

  private state(): SfaState {
    return {
      playSec: this.s.playSec, nowSec: this.now(), lastInterSec: this.lastInter, lastRewardSec: this.lastReward,
      interLoaded: this.ads.interReady(), winsToday: this.s.winsToday, lifetimeDay: day() - this.s.firstDay,
    };
  }

  private async showInter(position: string): Promise<void> {
    if (ownsPack("noads")) return; // bought: no interstitials, rewarded ads stay
    if (!this.ads.interReady()) {
      logEvent("ad_not_ready", { ad_format: "interstitial", placement: position, reason: "not_loaded", ad_platform: "AppLovin" });
      return;
    }
    const hadBanner = this.bannerOn;
    if (hadBanner) this.setBanner(false);
    const shown = await this.ads.showInter(position);
    if (shown) {
      this.lastInter = this.now();
      this.s.countShowSFA++;
      this.save();
      logEvent("show_full_ad", { position });
      logEvent("sfa_position", { level: gameLevel(), position, count: this.s.countShowSFA });
    }
    if (hadBanner) this.syncBanner();
  }

  /** The player finished a level (Win > Next). */
  levelWin() {
    if (this.s.winDay !== day()) { this.s.winDay = day(); this.s.winsToday = 0; }
    this.s.winsToday++;
    this.save();
    if (winInter(this.p, this.state())) void this.showInter("win");
  }

  /** First screen after launch (AdsController "open"), off unless AppOpenSfa. */
  appOpen() {
    if (openInter(this.p, this.state(), gameLevel())) void this.showInter("open");
  }

  /** A rewarded ad finished showing (OnRewardAdsShown). */
  rewardShown(placement: string, rewarded: boolean) {
    if (!rewarded) return;
    this.lastReward = this.now();
    this.lastInter = this.now(); // isResetInterCD, on by default
    this.s.countShowSRA++;
    this.save();
    logEvent("sra_position", { level: gameLevel(), position: placement, shown_as: "rewarded", count: this.s.countShowSRA });
    logEvent("show_reward_ad", { position: placement });
    const n = this.s.countShowSRA;
    if (n % 5 === 0 && n < 100) logEvent(`reward_${n}`);
  }

  rewardNotReady() {
    logEvent("ad_not_ready", { ad_format: "rewarded", placement: "unknown", reason: "not_loaded", ad_platform: "AppLovin" });
  }

  // ---- banner

  private wantBanner = () => false;

  /** isPlayScreen: true when the play screen is in front with nothing over it. */
  startBanner(isPlayScreen: () => boolean) {
    this.wantBanner = isPlayScreen;
    void onNative("banner", (e) => {
      document.documentElement.style.setProperty("--banner-h", `${e.height}px`);
    });
    // Cheap enough: a few class checks every 300 ms; MutationObserver on the whole game would fire on every tap.
    setInterval(() => this.syncBanner(), 300);
    this.syncBanner();
  }

  private syncBanner() {
    const want = !this.ads.showing && this.wantBanner();
    if (want !== this.bannerOn) this.setBanner(want);
  }

  private setBanner(on: boolean) {
    this.bannerOn = on;
    void (on ? Native.showBanner() : Native.hideBanner()).catch(() => {});
  }
}
