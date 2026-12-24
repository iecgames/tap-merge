package com.tap.merge.idle;

import android.app.Activity;
import android.os.Handler;
import android.util.Log;
import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClient.BillingResponseCode;
import com.android.billingclient.api.BillingClient.ProductType;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.ProductDetails.OneTimePurchaseOfferDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.function.IntConsumer;

/**
 * Google Play Billing for one-time products. It only talks to Play: which packs exist, what they give and that each
 * purchase is handed over once is decided in JS (src/game/iap.ts). Everything here runs on the main thread.
 *
 * products = prices, buy = Google's sheet, owned = purchases not used up, finish = consume or acknowledge.
 * A purchase reaches JS as the event "purchase"; one that JS missed is in owned at the next start.
 */
final class Billing {
    private static final String TAG = "Billing";

    private final Activity activity;
    private final Handler main;
    private final Consumer<JSObject> onPurchase;
    private final BillingClient client;
    private final Map<String, ProductDetails> details = new HashMap<>();
    private final List<IntConsumer> waiting = new ArrayList<>();
    private boolean connecting;
    private PluginCall buying;

    Billing(Activity activity, Handler main, Consumer<JSObject> onPurchase) {
        this.activity = activity;
        this.main = main;
        this.onPurchase = onPurchase;
        client = BillingClient.newBuilder(activity)
            .setListener((r, purchases) -> main.post(() -> updated(r, purchases)))
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .enableAutoServiceReconnection()
            .build();
    }

    /** Runs next with OK once connected to Play, or with the error. */
    private void connected(IntConsumer next) {
        if (client.isReady()) { next.accept(BillingResponseCode.OK); return; }
        waiting.add(next);
        if (connecting) return;
        connecting = true;
        client.startConnection(new BillingClientStateListener() {
            @Override public void onBillingSetupFinished(BillingResult r) { main.post(() -> flush(r.getResponseCode(), r.getDebugMessage())); }
            @Override public void onBillingServiceDisconnected() { main.post(() -> { if (connecting) flush(BillingResponseCode.SERVICE_DISCONNECTED, "disconnected"); }); }
        });
    }

    private void flush(int code, String why) {
        if (code != BillingResponseCode.OK) Log.w(TAG, "not connected: " + code + " " + why);
        connecting = false;
        List<IntConsumer> all = new ArrayList<>(waiting);
        waiting.clear();
        for (IntConsumer w : all) w.accept(code);
    }

    private static JSObject result(int code) {
        JSObject o = new JSObject();
        o.put("ok", code == BillingResponseCode.OK);
        o.put("code", code);
        return o;
    }

    private static OneTimePurchaseOfferDetails offerOf(ProductDetails d) {
        OneTimePurchaseOfferDetails o = d.getOneTimePurchaseOfferDetails();
        List<OneTimePurchaseOfferDetails> all = d.getOneTimePurchaseOfferDetailsList();
        return o != null ? o : all != null && !all.isEmpty() ? all.get(0) : null;
    }

    void products(PluginCall call, List<String> ids) {
        List<QueryProductDetailsParams.Product> list = new ArrayList<>();
        for (String id : ids) list.add(QueryProductDetailsParams.Product.newBuilder().setProductId(id).setProductType(ProductType.INAPP).build());
        connected(code -> {
            if (code != BillingResponseCode.OK) { products(call, code, new JSArray()); return; }
            client.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(list).build(), (r, found) -> main.post(() -> {
                JSArray out = new JSArray();
                for (ProductDetails d : found.getProductDetailsList()) {
                    OneTimePurchaseOfferDetails o = offerOf(d);
                    if (o == null) continue;
                    details.put(d.getProductId(), d);
                    JSObject p = new JSObject();
                    p.put("id", d.getProductId());
                    p.put("price", o.getFormattedPrice());
                    out.put(p);
                }
                Log.i(TAG, "products: " + r.getResponseCode() + " " + r.getDebugMessage() + ", " + out.length() + " of " + ids.size());
                products(call, r.getResponseCode(), out);
            }));
        });
    }

    private static void products(PluginCall call, int code, JSArray list) {
        JSObject o = result(code);
        o.put("products", list);
        o.put("debug", BuildConfig.DEBUG);
        call.resolve(o);
    }

    void buy(PluginCall call, String id) {
        if (buying != null) { bought(call, BillingResponseCode.DEVELOPER_ERROR, false); return; }
        buying = call;
        connected(code -> {
            ProductDetails d = details.get(id);
            if (code != BillingResponseCode.OK || d == null) { endBuy(code != BillingResponseCode.OK ? code : BillingResponseCode.ITEM_UNAVAILABLE, false); return; }
            BillingFlowParams.ProductDetailsParams.Builder p = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(d);
            OneTimePurchaseOfferDetails o = offerOf(d);
            if (o != null && o.getOfferToken() != null) p.setOfferToken(o.getOfferToken());
            List<BillingFlowParams.ProductDetailsParams> one = new ArrayList<>();
            one.add(p.build());
            BillingResult r = client.launchBillingFlow(activity, BillingFlowParams.newBuilder().setProductDetailsParamsList(one).build());
            if (r.getResponseCode() != BillingResponseCode.OK) endBuy(r.getResponseCode(), false); // else updated() ends it
        });
    }

    /** Google's sheet has closed, or a purchase came in from outside (a slow payment, a promo code). */
    private void updated(BillingResult r, List<Purchase> purchases) {
        boolean pending = false;
        Log.i(TAG, "purchase: " + r.getResponseCode() + " " + r.getDebugMessage());
        if (r.getResponseCode() == BillingResponseCode.OK && purchases != null) {
            for (Purchase p : purchases) {
                pending |= p.getPurchaseState() == Purchase.PurchaseState.PENDING;
                onPurchase.accept(json(p));
            }
        }
        endBuy(r.getResponseCode(), pending);
    }

    private void endBuy(int code, boolean pending) {
        PluginCall call = buying;
        buying = null;
        if (call != null) bought(call, code, pending);
    }

    private static void bought(PluginCall call, int code, boolean pending) {
        JSObject o = result(code);
        o.put("status", code == BillingResponseCode.OK ? (pending ? "pending" : "ok")
            : code == BillingResponseCode.USER_CANCELED ? "cancel"
            : code == BillingResponseCode.ITEM_ALREADY_OWNED ? "owned" : "error");
        call.resolve(o);
    }

    private static JSObject json(Purchase p) {
        JSObject o = new JSObject();
        JSArray ids = new JSArray();
        for (String id : p.getProducts()) ids.put(id);
        o.put("token", p.getPurchaseToken());
        o.put("ids", ids);
        o.put("qty", p.getQuantity());
        o.put("state", p.getPurchaseState() == Purchase.PurchaseState.PURCHASED ? "bought" : "pending");
        o.put("acked", p.isAcknowledged());
        return o;
    }

    void owned(PluginCall call) {
        connected(code -> {
            if (code != BillingResponseCode.OK) { owned(call, code, new JSArray()); return; }
            client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(ProductType.INAPP).build(), (r, list) -> main.post(() -> {
                JSArray out = new JSArray();
                for (Purchase p : list) out.put(json(p));
                owned(call, r.getResponseCode(), out);
            }));
        });
    }

    private static void owned(PluginCall call, int code, JSArray list) {
        JSObject o = result(code);
        o.put("purchases", list);
        call.resolve(o);
    }

    void finish(PluginCall call, String token, boolean consume) {
        connected(code -> {
            if (code != BillingResponseCode.OK) { call.resolve(result(code)); return; }
            if (consume) client.consumeAsync(ConsumeParams.newBuilder().setPurchaseToken(token).build(), (r, t) -> finished(call, "consume", r));
            else client.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(token).build(), r -> finished(call, "acknowledge", r));
        });
    }

    private void finished(PluginCall call, String how, BillingResult r) {
        Log.i(TAG, how + ": " + r.getResponseCode() + " " + r.getDebugMessage());
        call.resolve(result(r.getResponseCode()));
    }
}
