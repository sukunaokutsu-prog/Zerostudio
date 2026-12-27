# ZERO Checkpoint — Phase 5 Complete (GitHub Actions APK Build) — 2026-12-27

Repo: github.com/sukunaokutsu-prog/Zerostudio · branch `arena/05bc9958-zerostudio`
Workflow: `.github/workflows/build-apk.yml` — run **52143562568** → ALL STEPS GREEN
Run URL: https://github.com/sukunaokutsu-prog/Zerostudio/actions/runs/52143562568

## Status: VERIFIED COMPLETE

Pipeline (JDK 21 temurin, Node 20): `npm ci → tsc --noEmit → vite build → embed dist into
android assets → gradlew assembleDebug → stage → upload-artifact → publish logs+APK to branch`.

**BUILD SUCCESSFUL in 1m 45s — 213 actionable tasks.**

### Deliverable
- `dist-apk/ZERO-v1.0.0-debug.apk` — 7,554,586 bytes
- SHA-256 `f25845345290a0f271a4e8991fcfbc6d587a0a9e2032ee7adcbc1f723072ee84`
  (matches CI-recorded `build-logs/5-sha256.txt` byte-for-byte)
- Also committed on branch at `ci-out/ZERO-v1.0.0-debug.apk` (commit `8e03a4c`)

### APK verification performed
- Valid zip (PK magic), 912 entries, `resources.arsc` + 8 dex files (11.3 MB compiled code).
- Binary manifest (UTF-16 pool) contains: `app.zero.fabric`, `MainActivity`,
  INTERNET, POST_NOTIFICATIONS, VIBRATE, RECORD_AUDIO.
- `resources.arsc` contains app label `ZERO`.
- Embedded web bundle present: `assets/public/index.html` with `<title>ZERO</title>`.
- Monochrome icons: carved-0 launcher mipmaps (all densities) + `res/drawable/ic_stat_zero.xml`
  + splash drawables.

### CI debugging history (for the record)
1. `npx cap sync android` failed on runners (exit 1, logs unreadable without sign-in) →
   replaced with deterministic manual embed of `dist/` into committed android assets.
2. `.gitignore` `*.log` silently swallowed CI log publishing → switched to `.txt` logs.
3. Runner default GITHUB_TOKEN was read-only → `permissions: contents: write` added.
4. Capacitor template's `android/.gitignore` ignored generated files CI needs
   (capacitor-cordova-android-plugins, assets/public, capacitor.config.json) → un-ignored and
   committed so Gradle configures without the cap CLI.
5. `ExampleUnitTest.java` had been misplaced into `src/main/java` (junit not on main
   classpath) → moved to proper `src/test` / `src/androidTest` source sets.

## Next: Phase 6 — final verification sweep + Drive delivery (final_apk + fresh source
snapshot) + user handoff.
