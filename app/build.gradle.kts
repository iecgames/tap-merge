plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// CI sets VERSION_BUILD_VAR to the run number, like the Unity pipelines do.
val buildNumber = (System.getenv("VERSION_BUILD_VAR") ?: "").toIntOrNull() ?: 1

// Release signing comes from the environment (ci/build.sh writes the keystore).
// Without it the release build is signed with the debug key, which is fine for test builds.
val keystorePath: String? = System.getenv("ANDROID_KEYSTORE_PATH")?.takeIf { it.isNotBlank() && file(it).exists() }

android {
    namespace = "com.tap.merge.idle"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.tap.merge.idle"
        minSdk = 24
        targetSdk = 35
        versionCode = buildNumber
        versionName = "1.0.0"
    }

    signingConfigs {
        if (keystorePath != null) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASS")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASS")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = if (keystorePath != null) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true }
    testOptions { unitTests.isReturnDefaultValues = true }
}

dependencies {
    val bom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(bom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.animation:animation")
    implementation("androidx.activity:activity-compose:1.9.3")
    debugImplementation("androidx.compose.ui:ui-tooling")

    // Ads: AppLovin MAX + the mediation adapters idle-engine-simulator ships (dev/android).
    // Amazon TAM is left out: it needs Amazon slot ids per ad unit and idle engine has none for rewarded.
    implementation("com.applovin:applovin-sdk:13.6.4")
    listOf(
        "bidmachine-adapter:3.7.1.0", "bigoads-adapter:5.10.1.0", "bytedance-adapter:7.6.0.5.0",
        "chartboost-adapter:9.8.3.0", "facebook-adapter:6.22.0.0", "fyber-adapter:8.4.2.0",
        "google-ad-manager-adapter:25.4.0.0", "google-adapter:25.4.0.0", "inmobi-adapter:10.7.8.0",
        "ironsource-adapter:8.4.0.0.0", "mintegral-adapter:17.0.61.0", "mobilefuse-adapter:1.8.0.1",
        "moloco-adapter:4.11.1.0", "ogury-presage-adapter:6.0.0.1", "pubmatic-adapter:4.4.0.0",
        "smaato-adapter:22.7.1.0", "unityads-adapter:4.18.1.0", "verve-adapter:3.1.0.0",
        "vungle-adapter:7.7.1.0", "yandex-adapter:8.1.0.0",
    ).forEach { implementation("com.applovin.mediation:$it") }
    implementation("com.hyprmx.android:HyprMX-Max:6.4.3.0")
    constraints {
        // Adapters pull browser 1.9.0, which needs compileSdk 36 / AGP 8.9; 1.8.0 serves them the same.
        implementation("androidx.browser:browser") { version { strictly("1.8.0") } }
    }
    testImplementation("junit:junit:4.13.2")
}
