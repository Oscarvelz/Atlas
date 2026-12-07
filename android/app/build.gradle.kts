plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
// versionCode = android/version.txt locally, the GitHub Actions run number in CI (release tag android-N).
val code = (System.getenv("VERSION_CODE") ?: "1").toInt()
// The signing key never lives in this public repo. CI signs only when the ATLAS_KS_B64 / ATLAS_KS_PASS
// secrets exist (decoded to a temp file, path in ATLAS_KS_FILE); otherwise it builds an unsigned APK
// that is signed privately with the same key.
val ksFile = System.getenv("ATLAS_KS_FILE")
val ksPass = System.getenv("ATLAS_KS_PASS")
android {
    namespace = "com.oscarvelz.atlas"
    compileSdk = 34
    defaultConfig {
        applicationId = "com.oscarvelz.atlas"
        minSdk = 30
        targetSdk = 34
        versionCode = code
        versionName = "1.0.$code"
    }
    if (!ksFile.isNullOrBlank() && !ksPass.isNullOrBlank()) {
        signingConfigs {
            create("rel") {
                storeFile = file(ksFile)
                storePassword = ksPass
                keyAlias = "atlas"
                keyPassword = ksPass
                storeType = "pkcs12"
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            if (!ksFile.isNullOrBlank() && !ksPass.isNullOrBlank()) signingConfig = signingConfigs.getByName("rel")
        }
    }
    buildFeatures { buildConfig = true }
    lint { checkReleaseBuilds = false; abortOnError = false }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}
