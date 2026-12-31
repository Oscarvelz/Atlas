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
        manifestPlaceholders["nombre"] = "Atlas"
        buildConfigField("boolean", "DE_PRUEBA", "false")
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
        // Atlas de prueba: otra app, con otro nombre y otros datos, que lleva la web
        // de esta misma rama dentro. Se instala al lado de la de siempre sin tocarla.
        debug {
            applicationIdSuffix = ".prueba"
            versionNameSuffix = "-prueba"
            manifestPlaceholders["nombre"] = "Atlas de prueba"
            buildConfigField("boolean", "DE_PRUEBA", "true")
        }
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

val webDePrueba = tasks.register<Copy>("webDePrueba") {
    from(rootProject.file("../docs"))
    into(layout.buildDirectory.dir("web-de-prueba/web"))
}
android.sourceSets.getByName("debug").assets.srcDir(layout.buildDirectory.dir("web-de-prueba"))
tasks.configureEach { if (name == "mergeDebugAssets") dependsOn(webDePrueba) }
