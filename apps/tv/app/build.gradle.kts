import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.serialization")
}

val localProperties = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.isFile) file.inputStream().use { load(it) }
}

fun readLocalEnv(name: String): String? {
    val files = listOf(rootProject.file(".env.local"), rootProject.file(".env"))
    for (file in files) {
        if (!file.isFile) continue
        val value = file.readLines()
            .map { it.trim() }
            .filter { it.isNotEmpty() && !it.startsWith("#") }
            .map { it.removePrefix("export ").trim() }
            .firstOrNull { it.substringBefore("=").trim() == name }
            ?.substringAfter("=", "")
            ?.trim()
            ?.removeSurrounding("\"")
            ?.removeSurrounding("'")
        if (!value.isNullOrEmpty()) return value
    }
    return null
}

val debugIntervalMinutes = (
    (project.findProperty("quizpauseDebugIntervalMinutes") as String?)
        ?: System.getenv("QUIZPAUSE_DEBUG_INTERVAL_MINUTES")
        ?: readLocalEnv("QUIZPAUSE_DEBUG_INTERVAL_MINUTES")
        ?: "1"
    ).trim().toIntOrNull() ?: 1

val apiBaseUrl = (project.findProperty("quizpauseApiBaseUrl") as String?)
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
    ?: System.getenv("QUIZPAUSE_API_BASE_URL")
        ?.trim()
        ?.takeIf { it.isNotEmpty() }
    ?: readLocalEnv("QUIZPAUSE_API_BASE_URL")
    ?: localProperties.getProperty("quizpauseApiBaseUrl")
        ?.trim()
        ?.takeIf { it.isNotEmpty() }
    ?: "http://10.0.2.2:8789"

android {
    namespace = "com.quizpause.tv"
    compileSdk = 35

    buildFeatures {
        buildConfig = true
    }

    defaultConfig {
        applicationId = "com.quizpause.tv"
        minSdk = 21
        targetSdk = 34
        versionCode = 1
        versionName = "0.1.0"
        buildConfigField("String", "API_BASE_URL", "\"$apiBaseUrl\"")
        buildConfigField("int", "DEBUG_INTERVAL_MINUTES", debugIntervalMinutes.toString())
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation(kotlin("stdlib"))
    implementation("com.google.zxing:core:3.5.3")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
    testImplementation("junit:junit:4.13.2")
}

tasks.withType<Test>().configureEach {
    workingDir = rootProject.projectDir.parentFile
}
