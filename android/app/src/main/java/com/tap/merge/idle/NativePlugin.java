package com.tap.merge.idle;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.applovin.mediation.MaxAd;
import com.applovin.mediation.MaxError;
import com.applovin.mediation.MaxReward;
import com.applovin.mediation.MaxRewardedAdListener;
import com.applovin.mediation.ads.MaxRewardedAd;
import com.applovin.sdk.AppLovinMediationProvider;
import com.applovin.sdk.AppLovinSdk;
import com.applovin.sdk.AppLovinSdkInitializationConfiguration;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * JS bridge "Native" (src/platform/native.ts).
 *
 * Rewarded ads through AppLovin MAX, ported from the Kotlin app's MaxAds: one ad kept loaded, reloaded after each
 * show, failed loads retried with backoff (2, 4 ... 64 s). The result goes to JS when the ad closes, so the game
 * resumes with the reward. "rewardedReady" events tell JS when an ad is (no longer) loaded.
 *
 * legacySave: the Kotlin app's save, so a player who updates keeps their progress.
 */
@CapacitorPlugin(name = "Native")
public class NativePlugin extends Plugin implements MaxRewardedAdListener {
    private static final String TAG = "MaxAds";

    private final Handler main = new Handler(Looper.getMainLooper());
    private MaxRewardedAd ad;
    private int retry;
    private boolean rewarded;
    private PluginCall showing;

    @Override
    public void load() {
        // Like the Kotlin MainActivity: the SDK starts with the activity, not when JS gets round to it.
        Activity activity = getActivity();
        AppLovinSdkInitializationConfiguration cfg = AppLovinSdkInitializationConfiguration.builder(BuildConfig.MAX_SDK_KEY)
            .setMediationProvider(AppLovinMediationProvider.MAX)
            .build();
        AppLovinSdk.getInstance(activity).initialize(cfg, config -> {
            ad = MaxRewardedAd.getInstance(BuildConfig.MAX_REWARDED_ID, activity);
            ad.setListener(this);
            ad.loadAd();
        });
    }

    private boolean isReady() {
        return ad != null && ad.isReady() && showing == null;
    }

    private void notifyReady() {
        JSObject r = new JSObject();
        r.put("ready", isReady());
        notifyListeners("rewardedReady", r);
    }

    @PluginMethod
    public void isRewardedReady(PluginCall call) {
        main.post(() -> {
            JSObject r = new JSObject();
            r.put("ready", isReady());
            call.resolve(r);
        });
    }

    @PluginMethod
    public void showRewarded(PluginCall call) {
        String placement = call.getString("placement", "default");
        main.post(() -> {
            if (!isReady()) {
                resolve(call, false);
                return;
            }
            rewarded = false;
            showing = call;
            notifyReady();
            ad.showAd(placement, getActivity());
        });
    }

    @PluginMethod
    public void showMediationDebugger(PluginCall call) {
        main.post(() -> {
            AppLovinSdk.getInstance(getContext()).showMediationDebugger();
            call.resolve();
        });
    }

    /** The Kotlin app kept its save as one JSON string: SharedPreferences "tapmerge", key "tapmerge.v3". */
    @PluginMethod
    public void legacySave(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("tapmerge", Context.MODE_PRIVATE);
        JSObject r = new JSObject();
        String save = prefs.getString("tapmerge.v3", null);
        r.put("save", save != null ? save : JSObject.NULL);
        call.resolve(r);
    }

    private static void resolve(PluginCall call, boolean ok) {
        JSObject r = new JSObject();
        r.put("rewarded", ok);
        call.resolve(r);
    }

    private void finish() {
        PluginCall call = showing;
        if (call == null) return;
        showing = null;
        resolve(call, rewarded);
        if (ad != null) ad.loadAd();
        notifyReady();
    }

    @Override
    public void onAdLoaded(MaxAd maxAd) {
        retry = 0;
        Log.i(TAG, "rewarded loaded: " + maxAd.getNetworkName());
        notifyReady();
    }

    @Override
    public void onAdLoadFailed(String adUnitId, MaxError error) {
        Log.w(TAG, "rewarded load failed: " + error.getCode() + " " + error.getMessage());
        retry++;
        main.postDelayed(() -> { if (ad != null) ad.loadAd(); }, 1000L << Math.min(6, retry));
    }

    @Override
    public void onAdDisplayed(MaxAd maxAd) {}

    @Override
    public void onAdDisplayFailed(MaxAd maxAd, MaxError error) {
        Log.w(TAG, "rewarded display failed: " + error.getCode() + " " + error.getMessage());
        rewarded = false;
        finish();
    }

    @Override
    public void onUserRewarded(MaxAd maxAd, MaxReward reward) {
        rewarded = true;
    }

    // Reward is handed to the game once the ad is closed, so the game resumes with it.
    @Override
    public void onAdHidden(MaxAd maxAd) {
        finish();
    }

    @Override
    public void onAdClicked(MaxAd maxAd) {}
}
