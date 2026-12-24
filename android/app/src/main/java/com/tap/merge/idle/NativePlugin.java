package com.tap.merge.idle;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.amazon.device.ads.AdError;
import com.amazon.device.ads.AdRegistration;
import com.amazon.device.ads.DTBAdCallback;
import com.amazon.device.ads.DTBAdNetwork;
import com.amazon.device.ads.DTBAdNetworkInfo;
import com.amazon.device.ads.DTBAdRequest;
import com.amazon.device.ads.DTBAdResponse;
import com.amazon.device.ads.DTBAdSize;
import com.amazon.device.ads.MRAIDPolicy;
import com.applovin.mediation.MaxAd;
import com.applovin.mediation.MaxAdFormat;
import com.applovin.mediation.MaxAdListener;
import com.applovin.mediation.MaxAdViewConfiguration;
import com.applovin.mediation.MaxAdViewAdListener;
import com.applovin.mediation.MaxError;
import com.applovin.mediation.MaxReward;
import com.applovin.mediation.MaxRewardedAdListener;
import com.applovin.mediation.ads.MaxAdView;
import com.applovin.mediation.ads.MaxInterstitialAd;
import com.applovin.mediation.ads.MaxRewardedAd;
import com.applovin.sdk.AppLovinMediationProvider;
import com.applovin.sdk.AppLovinSdk;
import com.applovin.sdk.AppLovinSdkInitializationConfiguration;
import com.applovin.sdk.AppLovinSdkUtils;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.remoteconfig.FirebaseRemoteConfig;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import org.json.JSONException;

/**
 * JS bridge "Native" (src/platform/native.ts): AppLovin MAX rewarded, interstitial and banner, set up like the
 * studio's Unity ApplovinModule. Amazon APS is initialised before MAX and pre-bids each format that has an Amazon
 * slot (only the banner for now); a format without one loads from MAX alone. Every paid impression goes to
 * Tracking.adRevenue (Firebase, Facebook, Adjust).
 *
 * Rewarded and interstitial keep one ad loaded, reload after each show and retry failed loads with backoff
 * (2, 4 ... 64 s). show* resolve when the ad closes, so the game resumes after it. The policy for when an
 * interstitial may show lives in JS (src/platform/ads.ts); this class only shows what it is asked to.
 */
@CapacitorPlugin(name = "Native")
public class NativePlugin extends Plugin {
    private static final String TAG = "MaxAds";

    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean sdkReady;

    // ------------------------------------------------------- page started
    // Main thread only. True once Capacitor has reset the plugins' listeners for the page (see MainActivity).
    private static boolean pageStarted;
    private static final List<PluginCall> pageWaiters = new ArrayList<>();

    static void pageStarted() {
        pageStarted = true;
        for (PluginCall c : pageWaiters) c.resolve();
        pageWaiters.clear();
    }

    /** Resolves once listeners added from now on are kept: src/platform/native.ts adds every listener after it. */
    @PluginMethod
    public void pageReady(PluginCall call) {
        main.post(() -> { if (pageStarted) call.resolve(); else pageWaiters.add(call); });
    }

    @Override
    public void load() {
        // Like the Kotlin MainActivity: the SDKs start with the activity, not when JS gets round to it.
        Activity activity = getActivity();
        billing = new Billing(activity, main, p -> notifyListeners("purchase", p));
        Tracking.init(activity);
        // Remote Config, fetched once per launch like FirebaseRemoteConfigModule; JS reads MTK_SFA_Parameters from it.
        FirebaseRemoteConfig.getInstance().fetchAndActivate().addOnCompleteListener(t -> {
            JSObject r = new JSObject();
            r.put("ok", t.isSuccessful());
            notifyListeners("remoteConfig", r, true);
        });

        if (!BuildConfig.AMAZON_APP_ID.isEmpty()) {
            // ApplovinModule.Init under PluginMaxAmazonNetwork.
            AdRegistration.getInstance(BuildConfig.AMAZON_APP_ID, activity);
            AdRegistration.enableTesting(false);
            AdRegistration.enableLogging(false);
            AdRegistration.useGeoLocation(false);
            AdRegistration.setMRAIDPolicy(MRAIDPolicy.CUSTOM);
            AdRegistration.setMRAIDSupportedVersions(new String[] {"1.0", "2.0", "3.0"});
        }

        List<String> units = new ArrayList<>();
        for (String id : new String[] {BuildConfig.MAX_BANNER_ID, BuildConfig.MAX_INTER_ID, BuildConfig.MAX_REWARDED_ID}) {
            if (!id.isEmpty()) units.add(id);
        }
        AppLovinSdkInitializationConfiguration cfg = AppLovinSdkInitializationConfiguration.builder(BuildConfig.MAX_SDK_KEY)
            .setMediationProvider(AppLovinMediationProvider.MAX)
            .setAdUnitIds(units)
            .build();
        if (BuildConfig.DEBUG) AppLovinSdk.getInstance(activity).getSettings().setVerboseLogging(true);
        AppLovinSdk.getInstance(activity).initialize(cfg, config -> {
            sdkReady = true;
            initRewarded(activity);
            initInter(activity);
            if (bannerWanted) createBanner();
        });
    }

    // ---------------------------------------------------------------- purchases (Billing.java)

    private Billing billing;

    @PluginMethod
    public void billingProducts(PluginCall call) throws JSONException {
        List<String> ids = call.getArray("ids").toList();
        main.post(() -> billing.products(call, ids));
    }

    @PluginMethod
    public void billingBuy(PluginCall call) {
        String id = call.getString("id", "");
        main.post(() -> billing.buy(call, id));
    }

    @PluginMethod
    public void billingOwned(PluginCall call) { main.post(() -> billing.owned(call)); }

    @PluginMethod
    public void billingFinish(PluginCall call) {
        String token = call.getString("token", "");
        boolean consume = Boolean.TRUE.equals(call.getBoolean("consume", false));
        main.post(() -> billing.finish(call, token, consume));
    }

    // ---------------------------------------------------------------- rewarded

    private MaxRewardedAd rewardedAd;
    private int rewardedRetry;
    private boolean rewarded;
    private PluginCall rewardedCall;

    private void initRewarded(Activity activity) {
        if (BuildConfig.MAX_REWARDED_ID.isEmpty()) return;
        rewardedAd = MaxRewardedAd.getInstance(BuildConfig.MAX_REWARDED_ID, activity);
        rewardedAd.setRevenueListener(ad -> Tracking.adRevenue(ad, "rev_reward_ad"));
        rewardedAd.setListener(new MaxRewardedAdListener() {
            @Override public void onAdLoaded(MaxAd ad) {
                rewardedRetry = 0;
                Log.i(TAG, "rewarded loaded: " + ad.getNetworkName());
                notifyReady();
            }
            @Override public void onAdLoadFailed(String adUnitId, MaxError error) {
                Log.w(TAG, "rewarded load failed: " + error.getCode() + " " + error.getMessage());
                rewardedRetry++;
                main.postDelayed(() -> { if (rewardedAd != null) rewardedAd.loadAd(); }, 1000L << Math.min(6, rewardedRetry));
            }
            @Override public void onAdDisplayed(MaxAd ad) {}
            @Override public void onAdDisplayFailed(MaxAd ad, MaxError error) {
                Log.w(TAG, "rewarded display failed: " + error.getCode() + " " + error.getMessage());
                rewarded = false;
                finishRewarded();
            }
            @Override public void onUserRewarded(MaxAd ad, MaxReward reward) { rewarded = true; }
            // The reward is handed to the game once the ad is closed, so the game resumes with it.
            @Override public void onAdHidden(MaxAd ad) { finishRewarded(); }
            @Override public void onAdClicked(MaxAd ad) {}
        });
        // APS LoadAd is called once (ApplovinModule.RequestRewardedVideoAmazon); MAX keeps the bid for its reloads.
        amazonVideoThenLoad(BuildConfig.AMAZON_REWARD_ID, rewardedAd::setLocalExtraParameter, rewardedAd::loadAd);
    }

    private interface Extra { void set(String key, Object value); }

    /** Amazon video pre-bid (320x480) handed to MAX, then the MAX load either way. No slot: just the MAX load. */
    private void amazonVideoThenLoad(String slot, Extra extra, Runnable load) {
        if (BuildConfig.AMAZON_APP_ID.isEmpty() || slot.isEmpty()) { load.run(); return; }
        boolean[] done = {false};
        Runnable once = () -> { if (!done[0]) { done[0] = true; load.run(); } };
        DTBAdRequest req = new DTBAdRequest(new DTBAdNetworkInfo(DTBAdNetwork.MAX));
        req.setSizes(new DTBAdSize.DTBVideo(320, 480, slot));
        req.loadAd(new DTBAdCallback() {
            @Override public void onSuccess(DTBAdResponse r) { main.post(() -> { extra.set("amazon_ad_response", r); once.run(); }); }
            @Override public void onFailure(AdError e) { main.post(() -> { extra.set("amazon_ad_error", e); once.run(); }); }
        });
        main.postDelayed(once, 5000); // APS does not always call back
    }

    private boolean isRewardedReady() {
        return rewardedAd != null && rewardedAd.isReady() && rewardedCall == null && interCall == null;
    }

    private JSObject readiness() {
        JSObject r = new JSObject();
        r.put("ready", isRewardedReady());
        r.put("inter", isInterReady());
        return r;
    }

    private void notifyReady() { notifyListeners("rewardedReady", readiness()); }

    @PluginMethod
    public void isRewardedReady(PluginCall call) {
        main.post(() -> call.resolve(readiness()));
    }

    @PluginMethod
    public void showRewarded(PluginCall call) {
        String placement = call.getString("placement", "default");
        main.post(() -> {
            if (!isRewardedReady()) {
                resolveRewarded(call, false);
                return;
            }
            rewarded = false;
            rewardedCall = call;
            notifyReady();
            rewardedAd.showAd(placement, getActivity());
        });
    }

    private static void resolveRewarded(PluginCall call, boolean ok) {
        JSObject r = new JSObject();
        r.put("rewarded", ok);
        call.resolve(r);
    }

    private void finishRewarded() {
        PluginCall call = rewardedCall;
        if (call == null) return;
        rewardedCall = null;
        resolveRewarded(call, rewarded);
        if (rewardedAd != null) rewardedAd.loadAd();
        notifyReady();
    }

    // ---------------------------------------------------------------- interstitial

    private MaxInterstitialAd interAd;
    private int interRetry;
    private PluginCall interCall;

    private void initInter(Activity activity) {
        if (BuildConfig.MAX_INTER_ID.isEmpty()) return;
        interAd = new MaxInterstitialAd(BuildConfig.MAX_INTER_ID, activity);
        interAd.setRevenueListener(ad -> Tracking.adRevenue(ad, "rev_full_ad"));
        interAd.setListener(new MaxAdListener() {
            @Override public void onAdLoaded(MaxAd ad) {
                interRetry = 0;
                Log.i(TAG, "inter loaded: " + ad.getNetworkName());
                notifyReady();
            }
            @Override public void onAdLoadFailed(String adUnitId, MaxError error) {
                Log.w(TAG, "inter load failed: " + error.getCode() + " " + error.getMessage());
                interRetry++;
                main.postDelayed(() -> { if (interAd != null) interAd.loadAd(); }, 1000L << Math.min(6, interRetry));
            }
            @Override public void onAdDisplayed(MaxAd ad) {}
            @Override public void onAdDisplayFailed(MaxAd ad, MaxError error) {
                Log.w(TAG, "inter display failed: " + error.getCode() + " " + error.getMessage());
                finishInter(false);
            }
            @Override public void onAdHidden(MaxAd ad) { finishInter(true); }
            @Override public void onAdClicked(MaxAd ad) {}
        });
        amazonVideoThenLoad(BuildConfig.AMAZON_INTER_ID, interAd::setLocalExtraParameter, interAd::loadAd);
    }

    private boolean isInterReady() {
        return interAd != null && interAd.isReady() && interCall == null && rewardedCall == null;
    }

    /** Resolves {shown} when the interstitial has closed, or at once with shown=false when none is loaded. */
    @PluginMethod
    public void showInter(PluginCall call) {
        String placement = call.getString("placement", "default");
        main.post(() -> {
            if (!isInterReady()) {
                JSObject r = new JSObject();
                r.put("shown", false);
                call.resolve(r);
                return;
            }
            interCall = call;
            notifyReady();
            interAd.showAd(placement, getActivity());
        });
    }

    private void finishInter(boolean shown) {
        PluginCall call = interCall;
        interCall = null;
        if (call != null) {
            JSObject r = new JSObject();
            r.put("shown", shown);
            call.resolve(r);
        }
        if (interAd != null) interAd.loadAd();
        notifyReady();
    }

    // ---------------------------------------------------------------- banner

    private boolean bannerWanted;
    /** Once a banner has been shown its strip stays reserved, so hiding it behind a dialog does not move the game. */
    private boolean bannerReserved;
    private MaxAdView banner;

    /** Shows the bottom banner (created on first use) and reports the height to keep free ("banner" event). */
    @PluginMethod
    public void showBanner(PluginCall call) {
        main.post(() -> {
            Log.i(TAG, "banner show");
            bannerWanted = true;
            bannerReserved = true;
            if (sdkReady) createBanner();
            if (banner != null) {
                banner.setVisibility(View.VISIBLE);
                banner.startAutoRefresh();
            }
            notifyBanner();
            call.resolve();
        });
    }

    @PluginMethod
    public void hideBanner(PluginCall call) {
        main.post(() -> {
            Log.i(TAG, "banner hide");
            bannerWanted = false;
            if (banner != null) {
                banner.setVisibility(View.GONE);
                // Keep a hidden banner from refreshing in the background (MAX docs).
                banner.setExtraParameter("allow_pause_auto_refresh_immediately", "true");
                banner.stopAutoRefresh();
            }
            notifyBanner();
            call.resolve();
        });
    }

    /** Height the page keeps free at the bottom: the adaptive banner height in dp (= CSS px), 0 before any banner. */
    private int bannerHeightDp() {
        if (!bannerReserved || BuildConfig.MAX_BANNER_ID.isEmpty()) return 0;
        return MaxAdFormat.BANNER.getAdaptiveSize(getActivity()).getHeight();
    }

    private void notifyBanner() {
        JSObject r = new JSObject();
        r.put("height", bannerHeightDp());
        notifyListeners("banner", r, true);
    }

    private void createBanner() {
        if (banner != null || BuildConfig.MAX_BANNER_ID.isEmpty()) return;
        Log.i(TAG, "banner create");
        Activity activity = getActivity();
        // Anchored adaptive banner: what the Unity MAX plugin gives by default (GetAdaptiveBannerHeight).
        MaxAdViewConfiguration adaptive = MaxAdViewConfiguration.builder()
            .setAdaptiveType(MaxAdViewConfiguration.AdaptiveType.ANCHORED)
            .build();
        MaxAdView view = new MaxAdView(BuildConfig.MAX_BANNER_ID, MaxAdFormat.BANNER, adaptive);
        banner = view;
        // ApplovinModule.LoadBannerAds: bottom centre, white background.
        view.setBackgroundColor(Color.WHITE);
        view.setRevenueListener(ad -> Tracking.adRevenue(ad, "rev_banner_ad"));
        view.setListener(new MaxAdViewAdListener() {
            @Override public void onAdLoaded(MaxAd ad) { Log.i(TAG, "banner loaded: " + ad.getNetworkName()); }
            @Override public void onAdLoadFailed(String adUnitId, MaxError error) { Log.w(TAG, "banner load failed: " + error.getCode()); }
            @Override public void onAdDisplayed(MaxAd ad) {}
            @Override public void onAdDisplayFailed(MaxAd ad, MaxError error) {}
            @Override public void onAdHidden(MaxAd ad) {}
            @Override public void onAdClicked(MaxAd ad) {}
            @Override public void onAdExpanded(MaxAd ad) {}
            @Override public void onAdCollapsed(MaxAd ad) {}
        });

        int heightPx = AppLovinSdkUtils.dpToPx(activity, MaxAdFormat.BANNER.getAdaptiveSize(activity).getHeight());
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, heightPx, Gravity.BOTTOM);
        ViewGroup content = activity.findViewById(android.R.id.content);
        content.addView(view, lp);
        // Edge-to-edge: the page runs under the navigation bar, so the banner sits just above it.
        activity.getWindow().getDecorView().addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> placeBanner());
        placeBanner();
        if (!bannerWanted) view.setVisibility(View.GONE);

        if (!BuildConfig.AMAZON_APP_ID.isEmpty() && !BuildConfig.AMAZON_BANNER_ID.isEmpty()) {
            // ApplovinModule.RequestBannerAmazon: a 320x50 bid handed to MAX, then MAX loads either way.
            // APS does not always call back (seen on an emulator): MAX loads after 5 s without a bid then.
            boolean[] loaded = {false};
            Runnable load = () -> { if (!loaded[0]) { loaded[0] = true; Log.i(TAG, "banner load"); view.loadAd(); } };
            DTBAdRequest req = new DTBAdRequest(new DTBAdNetworkInfo(DTBAdNetwork.MAX));
            req.setSizes(new DTBAdSize(320, 50, BuildConfig.AMAZON_BANNER_ID));
            req.loadAd(new DTBAdCallback() {
                @Override public void onSuccess(DTBAdResponse r) { main.post(() -> { view.setLocalExtraParameter("amazon_ad_response", r); load.run(); }); }
                @Override public void onFailure(AdError e) { main.post(() -> { view.setLocalExtraParameter("amazon_ad_error", e); load.run(); }); }
            });
            main.postDelayed(load, 5000);
        } else {
            view.loadAd();
        }
    }

    private void placeBanner() {
        if (banner == null) return;
        WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(getActivity().getWindow().getDecorView());
        int bottom = 0;
        if (insets != null) {
            Insets i = insets.getInsets(WindowInsetsCompat.Type.navigationBars() | WindowInsetsCompat.Type.displayCutout());
            bottom = i.bottom;
        }
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) banner.getLayoutParams();
        if (lp.bottomMargin == bottom) return;
        lp.bottomMargin = bottom;
        banner.setLayoutParams(lp);
    }

    // ---------------------------------------------------------------- misc

    /** An analytics event from JS (game events), to Firebase and Facebook. */
    @PluginMethod
    public void logEvent(PluginCall call) {
        String name = call.getString("name");
        if (name == null || name.isEmpty()) { call.reject("name missing"); return; }
        double value = call.getDouble("value", 1.0);
        JSObject p = call.getObject("params", new JSObject());
        Bundle b = new Bundle();
        Iterator<String> keys = p.keys();
        while (keys.hasNext()) {
            String k = keys.next();
            Object v = p.opt(k);
            if (v instanceof Integer || v instanceof Long) b.putLong(k, ((Number) v).longValue());
            else if (v instanceof Number) b.putDouble(k, ((Number) v).doubleValue());
            else if (v != null) b.putString(k, String.valueOf(v));
        }
        if (Boolean.TRUE.equals(call.getBoolean("game", false))) Tracking.game(name, b);
        else Tracking.event(name, value, b);
        call.resolve();
    }

    /** A Remote Config string ("" when the key has no value). */
    @PluginMethod
    public void getRemoteString(PluginCall call) {
        JSObject r = new JSObject();
        r.put("value", FirebaseRemoteConfig.getInstance().getString(call.getString("key", Tracking.SFA_KEY)));
        call.resolve(r);
    }

    /** ServicesController.OpenPrivacyPolicyURL. */
    @PluginMethod
    public void openPrivacyPolicy(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(BuildConfig.PRIVACY_POLICY_URL)));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("no browser");
        }
    }

    /**
     * ServicesController.SendMail: a mail to the support address, subject "<app> Android Support", body with the
     * version, then "Hello," for the player to write under. Device details help support answer.
     */
    @PluginMethod
    public void contactSupport(PluginCall call) {
        String app = getContext().getString(R.string.app_name);
        String body = app + " version: " + BuildConfig.VERSION_NAME + " (" + BuildConfig.VERSION_CODE + ")\n"
            + "Device: " + Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE + "\n\n"
            + "Hello,\n";
        Intent mail = new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:"));
        mail.putExtra(Intent.EXTRA_EMAIL, new String[] {BuildConfig.SUPPORT_EMAIL});
        mail.putExtra(Intent.EXTRA_SUBJECT, app + " Android Support");
        mail.putExtra(Intent.EXTRA_TEXT, body);
        try {
            getActivity().startActivity(Intent.createChooser(mail, "Support"));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("no mail app");
        }
    }

    @PluginMethod
    public void showMediationDebugger(PluginCall call) {
        main.post(() -> {
            AppLovinSdk.getInstance(getContext()).showMediationDebugger();
            call.resolve();
        });
    }

    @Override
    protected void handleOnResume() { Tracking.onResume(); }

    @Override
    protected void handleOnPause() { Tracking.onPause(); }
}
