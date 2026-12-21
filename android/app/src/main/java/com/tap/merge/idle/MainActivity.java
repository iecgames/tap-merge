package com.tap.merge.idle;

import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

/** The game is the web bundle (src/, built into assets/public); this activity hosts it and the "Native" plugin. */
public class MainActivity extends BridgeActivity {

    /** The game's background (#D9D3F5): drawn under the status and navigation bars, like the Kotlin app. */
    private static final int BG = 0xFFD9D3F5;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativePlugin.class);
        // Capacitor drops every plugin listener when the page starts (Bridge.reset in onPageStarted). On a first launch
        // the busy main thread runs that callback after the game's script has already added its listeners (back button,
        // ad readiness, Remote Config), so they were lost until the next launch. JS waits for this before adding them.
        bridgeBuilder.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageStarted(WebView webView) { NativePlugin.pageStarted(); }
        });
        super.onCreate(savedInstanceState);
        // Debug builds: chrome://inspect for the WebView (capacitor.config keeps it off otherwise).
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);
        EdgeToEdge.enable(this);
        // The background is always light: keep dark status / navigation icons even in system dark mode.
        WindowInsetsControllerCompat bars = new WindowInsetsControllerCompat(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(true);
        bars.setAppearanceLightNavigationBars(true);
        getWindow().getDecorView().setBackgroundColor(BG);
        WebView web = bridge.getWebView();
        web.setBackgroundColor(BG);
        if (web.getParent() instanceof View) ((View) web.getParent()).setBackgroundColor(BG);
    }
}
