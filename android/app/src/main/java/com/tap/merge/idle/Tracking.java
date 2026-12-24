package com.tap.merge.idle;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.util.Log;
import com.adjust.sdk.Adjust;
import com.adjust.sdk.AdjustAdRevenue;
import com.adjust.sdk.AdjustConfig;
import com.adjust.sdk.AdjustThirdPartySharing;
import com.adjust.sdk.LogLevel;
import com.applovin.mediation.MaxAd;
import com.facebook.appevents.AppEventsLogger;
import com.google.firebase.analytics.FirebaseAnalytics;
import com.google.firebase.remoteconfig.FirebaseRemoteConfig;
import java.math.BigDecimal;
import java.util.Currency;
import java.util.TimeZone;
import org.json.JSONObject;

/**
 * Analytics, the way the studio's Unity Services module does it (ServicesController.PushEvent and the analytic
 * modules): every event goes to Firebase Analytics and Facebook app events with the common params count, Dx, Dy,
 * cumulative_revenue and remote_ab_name; Adjust gets attribution and the ad revenue (AdjustAnalyticModule; no
 * Adjust event tokens are configured, as in Sand Jam). Ids come from build.gradle.
 */
final class Tracking {
    private static final String TAG = "Tracking";
    /** Remote Config key with the interstitial rules (Sand Jam's SWCP_SFA_Parameters); its ABVersion names the test. */
    static final String SFA_KEY = "MTK_SFA_Parameters";

    private static FirebaseAnalytics firebase;
    private static AppEventsLogger facebook;
    private static SharedPreferences prefs;
    private static boolean adjust;
    private static int dx = 1, dy = 1;

    private Tracking() {}

    static void init(Activity activity) {
        prefs = activity.getSharedPreferences("mtk_tracking", Context.MODE_PRIVATE);
        updateRetention();
        firebase = FirebaseAnalytics.getInstance(activity);
        // The Facebook SDK starts itself from the manifest ids; activateApp is FB.ActivateApp().
        AppEventsLogger.activateApp(activity.getApplication());
        facebook = AppEventsLogger.newLogger(activity);
        if (!BuildConfig.ADJUST_APP_TOKEN.isEmpty()) {
            // AdjustAnalyticModule.InitAdjust: production, preinstall tracking, logs off, no deferred deep link.
            AdjustConfig cfg = new AdjustConfig(activity.getApplicationContext(), BuildConfig.ADJUST_APP_TOKEN,
                AdjustConfig.ENVIRONMENT_PRODUCTION, true);
            cfg.enablePreinstallTracking();
            cfg.setLogLevel(LogLevel.SUPPRESS);
            cfg.setOnDeferredDeeplinkResponseListener(uri -> false);
            Adjust.initSdk(cfg);
            Adjust.trackThirdPartySharing(new AdjustThirdPartySharing(true));
            adjust = true;
        }
    }

    /** RetentionModule: Dx = days the app was opened on, Dy = days since the first open, both counting from 1. */
    private static void updateRetention() {
        long now = System.currentTimeMillis();
        long today = (now + TimeZone.getDefault().getOffset(now)) / 86_400_000L; // local calendar day
        long first = prefs.getLong("first_day", today);
        long last = prefs.getLong("last_day", today);
        dx = prefs.getInt("dx", 1) + (last != today ? 1 : 0);
        dy = (int) Math.max(1, today - first + 1);
        prefs.edit().putLong("first_day", first).putLong("last_day", today).putInt("dx", dx).apply();
    }

    static void onResume() {
        if (prefs != null) updateRetention();
        if (adjust) Adjust.onResume();
    }

    static void onPause() { if (adjust) Adjust.onPause(); }

    private static String abName() {
        try {
            String json = FirebaseRemoteConfig.getInstance().getString(SFA_KEY);
            if (!json.isEmpty()) return new JSONObject(json).optString("ABVersion", "Default");
        } catch (Exception ignored) {}
        return "Default";
    }

    private static double cumulativeRevenue() {
        return Double.longBitsToDouble(prefs.getLong("rev_total", Double.doubleToLongBits(0)));
    }

    /**
     * ServicesController.PushEvent: adds the common params, then Firebase (with value and currency USD; level stands
     * in for value when given) and Facebook (value as valueToSum). Every 10th show_full_ad + show_reward_ad also
     * logs a Facebook purchase of the ad revenue earned since the last one (PushFBLogPurchase).
     */
    static void event(String name, double value, Bundle params) {
        if (params == null) params = new Bundle();
        int count = prefs.getInt("count_" + name, 0) + 1;
        prefs.edit().putInt("count_" + name, count).apply();
        params.putLong("count", count);
        params.putLong("Dx", dx);
        params.putLong("Dy", dy);
        params.putDouble("cumulative_revenue", cumulativeRevenue());
        params.putString("remote_ab_name", abName());
        Log.d(TAG, name + " " + value + " " + params);

        if (firebase != null) {
            Bundle fb = new Bundle(params);
            if (params.containsKey("level")) fb.putDouble("value", params.getLong("level", 0));
            else fb.putDouble("value", value);
            fb.putString("currency", "USD");
            firebase.logEvent(name, fb);
        }
        if (facebook != null) facebook.logEvent(name, value, params);

        if (name.equals("show_full_ad") || name.equals("show_reward_ad")) {
            int shows = prefs.getInt("count_show_full_ad", 0) + prefs.getInt("count_show_reward_ad", 0);
            if (shows % 10 == 0 && facebook != null) {
                double total = cumulativeRevenue();
                double since = total - Double.longBitsToDouble(prefs.getLong("rev_fb_logged", Double.doubleToLongBits(0)));
                if (since > 0) facebook.logPurchase(BigDecimal.valueOf(since), Currency.getInstance("USD"));
                prefs.edit().putLong("rev_fb_logged", Double.doubleToLongBits(total)).apply();
            }
        }
    }

    /** Events of the game's economy (src/game/track.ts): Firebase only, without value and currency, so revenue reports stay clean. */
    static void game(String name, Bundle params) {
        params.putLong("Dx", dx);
        params.putLong("Dy", dy);
        params.putString("remote_ab_name", abName());
        Log.d(TAG, name + " " + params);
        if (firebase != null) firebase.logEvent(name, params);
    }

    /**
     * ApplovinModule.TrackAdRevenue: rev_banner_ad / rev_full_ad / rev_reward_ad, rev_all_ad and ad_impression,
     * then Adjust ad revenue ("applovin_max_sdk"). The revenue is added to cumulative_revenue first (ServiceData).
     */
    static void adRevenue(MaxAd ad, String revEvent) {
        double revenue = ad.getRevenue();
        if (revenue > 0) prefs.edit().putLong("rev_total", Double.doubleToLongBits(cumulativeRevenue() + revenue)).apply();
        String network = ad.getNetworkName();

        Bundle rev = new Bundle();
        rev.putDouble("revenue", revenue);
        rev.putString("ad_unit_id", ad.getAdUnitId());
        rev.putString("network_name", network);
        event(revEvent, revenue, rev);

        Bundle all = new Bundle();
        all.putString("ad_type", revEvent);
        all.putString("network_name", network);
        event("rev_all_ad", revenue, all);

        Bundle imp = new Bundle();
        imp.putString("ad_platform", "AppLovin");
        imp.putString("ad_source", network);
        imp.putString("ad_unit_name", ad.getAdUnitId());
        imp.putString("ad_format", ad.getFormat().getLabel());
        imp.putDouble("value", revenue);
        imp.putString("currency", "USD");
        event(FirebaseAnalytics.Event.AD_IMPRESSION, revenue, imp);

        if (adjust) {
            AdjustAdRevenue r = new AdjustAdRevenue("applovin_max_sdk");
            r.setRevenue(revenue, "USD");
            r.setAdRevenueNetwork(network);
            r.setAdRevenueUnit(ad.getAdUnitId());
            if (ad.getPlacement() != null) r.setAdRevenuePlacement(ad.getPlacement());
            Adjust.trackAdRevenue(r);
        }
    }
}
