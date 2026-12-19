package com.tap.merge.idle.ads

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.applovin.mediation.MaxAd
import com.applovin.mediation.MaxError
import com.applovin.mediation.MaxReward
import com.applovin.mediation.MaxRewardedAdListener
import com.applovin.mediation.ads.MaxRewardedAd
import com.applovin.sdk.AppLovinMediationProvider
import com.applovin.sdk.AppLovinSdk
import com.applovin.sdk.AppLovinSdkInitializationConfiguration
import com.tap.merge.idle.game.AdPlayer
import kotlin.math.min

/**
 * Rewarded ads through AppLovin MAX. Keeps one ad loaded; reloads after each show and
 * retries failed loads with backoff (2, 4 ... 64 s).
 *
 * Watch out: the SDK key and ad unit are idle-engine-simulator's (temporary). MAX ad units belong
 * to that app, so fill for this package is not guaranteed; replace them with this game's own units.
 */
class MaxAds(private val activity: Activity) : AdPlayer, MaxRewardedAdListener {
    private val main = Handler(Looper.getMainLooper())
    private var ad: MaxRewardedAd? = null
    private var retry = 0
    private var rewarded = false
    private var done: ((Boolean) -> Unit)? = null

    fun start() {
        val cfg = AppLovinSdkInitializationConfiguration.builder(SDK_KEY)
            .setMediationProvider(AppLovinMediationProvider.MAX)
            .build()
        AppLovinSdk.getInstance(activity).initialize(cfg) {
            ad = MaxRewardedAd.getInstance(REWARDED_ID, activity).also {
                it.setListener(this)
                it.loadAd()
            }
        }
    }

    override fun ready() = ad?.isReady == true && done == null

    override fun show(placement: String, done: (Boolean) -> Unit) {
        val a = ad
        if (a == null || !a.isReady || this.done != null) { done(false); return }
        rewarded = false
        this.done = done
        a.showAd(placement, activity)
    }

    private fun finish() {
        val d = done ?: return
        done = null
        d(rewarded)
        ad?.loadAd()
    }

    override fun onAdLoaded(maxAd: MaxAd) { retry = 0; Log.i(TAG, "rewarded loaded: ${maxAd.networkName}") }

    override fun onAdLoadFailed(adUnitId: String, error: MaxError) {
        Log.w(TAG, "rewarded load failed: ${error.code} ${error.message}")
        retry++
        main.postDelayed({ ad?.loadAd() }, 1000L shl min(6, retry))
    }

    override fun onAdDisplayed(maxAd: MaxAd) {}

    override fun onAdDisplayFailed(maxAd: MaxAd, error: MaxError) {
        Log.w(TAG, "rewarded display failed: ${error.code} ${error.message}")
        rewarded = false
        finish()
    }

    override fun onUserRewarded(maxAd: MaxAd, reward: MaxReward) { rewarded = true }

    // Reward is handed to the game once the ad is closed, so the game resumes with it.
    override fun onAdHidden(maxAd: MaxAd) = finish()

    override fun onAdClicked(maxAd: MaxAd) {}

    companion object {
        private const val TAG = "MaxAds"
        // idle-engine-simulator, Assets/_IEC/Config/Services/_ServicesConfig.asset (ApplovinConfig.android).
        private const val SDK_KEY = "HcGLca2V78QtCG23tsGZl-AXiq9RncI2DZNq9QJGTk7m_Apt04Rm2bImPSCA3UDG3b5C0PTZ8bJ7m7_nBQWE0p"
        private const val REWARDED_ID = "6cb32f5635bf4849"
    }
}
