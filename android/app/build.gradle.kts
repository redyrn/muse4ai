plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// --- Signing rilis stabil (update menimpa tanpa pairing ulang) ---
// Nilai TIDAK PERNAH ditulis di repo. Sumber, urutan prioritas:
//   1. Environment variable (CI secrets):
//      ANDROID_KEYSTORE_PATH, ANDROID_KEYSTORE_PASSWORD,
//      ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD
//   2. Gradle property (mis. ~/.gradle/gradle.properties lokal, bukan repo):
//      muse4ai.keystorePath, muse4ai.keystorePassword,
//      muse4ai.keyAlias, muse4ai.keyPassword
// Bila keempatnya ada -> build release ditandatangani kunci stabil itu.
// Bila sebagian ada -> build gagal menyebut nama yang kurang (tanpa nilai).
// Bila tidak ada sama sekali -> hanya debug yang boleh dipaketkan (kunci
// debug bawaan); assembleRelease/bundleRelease gagal dengan pesan jelas,
// TIDAK diam-diam memakai kunci debug untuk rilis.
fun signingValue(envName: String, propertyName: String): String? =
    System.getenv(envName)?.takeIf { it.isNotBlank() }
        ?: providers.gradleProperty(propertyName).orNull?.takeIf { it.isNotBlank() }

val releaseKeystorePath = signingValue("ANDROID_KEYSTORE_PATH", "muse4ai.keystorePath")
val releaseKeystorePassword =
    signingValue("ANDROID_KEYSTORE_PASSWORD", "muse4ai.keystorePassword")
val releaseKeyAlias = signingValue("ANDROID_KEY_ALIAS", "muse4ai.keyAlias")
val releaseKeyPassword = signingValue("ANDROID_KEY_PASSWORD", "muse4ai.keyPassword")
val releaseSigningValues = listOf(
    "ANDROID_KEYSTORE_PATH / muse4ai.keystorePath" to releaseKeystorePath,
    "ANDROID_KEYSTORE_PASSWORD / muse4ai.keystorePassword" to releaseKeystorePassword,
    "ANDROID_KEY_ALIAS / muse4ai.keyAlias" to releaseKeyAlias,
    "ANDROID_KEY_PASSWORD / muse4ai.keyPassword" to releaseKeyPassword
)
val releaseSigningConfigured = releaseSigningValues.all { it.second != null }
if (!releaseSigningConfigured && releaseSigningValues.any { it.second != null }) {
    val missing = releaseSigningValues.filter { it.second == null }.joinToString(", ") { it.first }
    throw GradleException(
        "Konfigurasi signing rilis Android tidak lengkap. Yang belum diset: $missing. " +
            "Set keempatnya lewat environment/CI secrets atau gradle property lokal; " +
            "jangan menulis nilai kunci/password ke repo."
    )
}

android {
    namespace = "id.redy.muse4ai.operator"
    compileSdk = 34

    defaultConfig {
        applicationId = "id.redy.muse4ai.operator"
        minSdk = 29
        targetSdk = 34
        versionCode = 3
        versionName = "0.3.0"
    }

    signingConfigs {
        if (releaseSigningConfigured) {
            create("release") {
                storeFile = file(releaseKeystorePath!!)
                storePassword = releaseKeystorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
                enableV1Signing = true
                enableV2Signing = true
            }
        }
    }

    buildTypes {
        debug {
            // APK uji: ditandatangani kunci debug bawaan Android.
            // BUKAN kunci rilis stabil; lihat README sebelum memasang.
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (releaseSigningConfigured) {
                signingConfig = signingConfigs.getByName("release")
            }
            // Tanpa signing stabil: sengaja tanpa signingConfig (bukan debug).
            // Paket rilis diblokir di bawah sampai secrets diset.
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

// Gerbang signing stabil: memaketkan rilis tanpa kunci stabil = gagal,
// supaya APK rilis tidak pernah diam-diam bertanda tangan debug/unsigned
// lalu diterbitkan sebagai update (Android menolak menimpa beda tanda
// tangan; pengguna terpaksa uninstall + pairing ulang).
if (!releaseSigningConfigured) {
    gradle.taskGraph.whenReady {
        val releasePackaging = allTasks.any {
            it.name in setOf(
                "assembleRelease", "bundleRelease",
                "packageRelease", "packageReleaseBundle"
            )
        }
        if (releasePackaging) {
            throw GradleException(
                "Signing rilis Android belum dikonfigurasi. Set environment " +
                    "ANDROID_KEYSTORE_PATH, ANDROID_KEYSTORE_PASSWORD, " +
                    "ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD (CI secrets) atau " +
                    "gradle property muse4ai.keystorePath/keystorePassword/" +
                    "keyAlias/keyPassword. Build debug tetap bisa: assembleDebug."
            )
        }
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.09.02")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.9.2")
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")

    testImplementation("junit:junit:4.13.2")
}
