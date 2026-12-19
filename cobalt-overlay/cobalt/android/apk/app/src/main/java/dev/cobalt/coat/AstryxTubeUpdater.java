package dev.cobalt.coat;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.widget.Button;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Hardened in-app updater for AstryxTube (BurbsKlopek/AstryxTube only).
 * Zero URLs cross the JS/Mojo bridge: endpoints are hardcoded and strictly allowlisted,
 * with HTTPS-only redirect validation, bounded size, PK magic bytes, SHA-256 verification,
 * and installed signing-certificate matching prior to PackageInstaller commit.
 */
public final class AstryxTubeUpdater {
  public static final String GITHUB_REPO = "BurbsKlopek/AstryxTube";
  public static final String UPDATE_APK_NAME = "astryxtube_update.apk";
  private static final String RELEASES_API_URL =
      "https://api.github.com/repos/" + GITHUB_REPO + "/releases/latest";
  private static final long MAX_APK_BYTES = 120L * 1024L * 1024L;
  private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
  private static final Handler MAIN = new Handler(Looper.getMainLooper());

  private AstryxTubeUpdater() {}

  public static final class ReleaseInfo {
    public final String version;
    public final String tag;
    public final String title;
    public final String notes;
    public final String apkName;
    public final String apkUrl;
    public final long apkSize;
    public final String sha256;

    ReleaseInfo(
        String version,
        String tag,
        String title,
        String notes,
        String apkName,
        String apkUrl,
        long apkSize,
        String sha256) {
      this.version = version;
      this.tag = tag;
      this.title = title;
      this.notes = notes;
      this.apkName = apkName;
      this.apkUrl = apkUrl;
      this.apkSize = apkSize;
      this.sha256 = sha256;
    }
  }

  private static int[] parseSemver(String raw) {
    String clean = raw == null ? "" : raw.trim();
    if (clean.startsWith("v") || clean.startsWith("V")) {
      clean = clean.substring(1);
    }
    int plus = clean.indexOf('+');
    if (plus >= 0) clean = clean.substring(0, plus);
    int dash = clean.indexOf('-');
    int pre = dash >= 0 ? 1 : 0;
    String core = dash >= 0 ? clean.substring(0, dash) : clean;
    String[] parts = core.split("\\.");
    int major = parts.length > 0 ? safeInt(parts[0]) : 0;
    int minor = parts.length > 1 ? safeInt(parts[1]) : 0;
    int patch = parts.length > 2 ? safeInt(parts[2]) : 0;
    return new int[] {major, minor, patch, pre};
  }

  private static int safeInt(String s) {
    try {
      return Integer.parseInt(s.trim());
    } catch (NumberFormatException e) {
      return 0;
    }
  }

  public static boolean isNewerVersion(String current, String latest) {
    int[] a = parseSemver(latest);
    int[] b = parseSemver(current);
    if (a[0] != b[0]) return a[0] > b[0];
    if (a[1] != b[1]) return a[1] > b[1];
    if (a[2] != b[2]) return a[2] > b[2];
    return b[3] == 1 && a[3] == 0;
  }

  static boolean isTrustedUpdateUrl(String url) {
    if (url == null) return false;
    String trimmed = url.trim();
    if (trimmed.isEmpty() || trimmed.length() > 2048) return false;
    for (int i = 0; i < trimmed.length(); i++) {
      char c = trimmed.charAt(i);
      if (Character.isISOControl(c) || Character.isWhitespace(c)) return false;
    }
    String lower = trimmed.toLowerCase(Locale.US);
    if (!lower.startsWith("https://")) return false;
    if (lower.contains("\\") || lower.contains("%2e") || lower.contains("%2f") || lower.contains("..")) {
      return false;
    }
    final URI uri;
    try {
      uri = new URI(trimmed).normalize();
    } catch (Exception e) {
      return false;
    }
    if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
    if (uri.getRawUserInfo() != null && !uri.getRawUserInfo().isEmpty()) return false;
    int port = uri.getPort();
    if (port != -1 && port != 443) return false;
    String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.US);
    String path = uri.getRawPath() == null ? "" : uri.getRawPath();
    if (path.contains("..")) return false;
    if ("github.com".equals(host)) {
      return path.toLowerCase(Locale.US)
          .startsWith("/" + GITHUB_REPO.toLowerCase(Locale.US) + "/releases/download/");
    }
    return "objects.githubusercontent.com".equals(host)
        || "release-assets.githubusercontent.com".equals(host);
  }

  private static String installedVersion(Context context) {
    try {
      PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
      return (info.versionName != null && !info.versionName.isEmpty()) ? info.versionName : "1.0.13";
    } catch (Exception e) {
      return "1.0.13";
    }
  }

  private static String formatMb(long bytes) {
    return String.format(Locale.US, "%.1f MB", bytes / (1024.0 * 1024.0));
  }

  private static String toHex(byte[] data) {
    StringBuilder sb = new StringBuilder(data.length * 2);
    for (byte b : data) {
      sb.append(String.format(Locale.US, "%02x", b & 0xff));
    }
    return sb.toString();
  }

  private static boolean isValidSha256(String hex) {
    if (hex == null || hex.length() != 64) return false;
    for (int i = 0; i < 64; i++) {
      char c = hex.charAt(i);
      if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return false;
    }
    return true;
  }

  public static void openUpdaterDialog(final Activity activity) {
    if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
    final Context appContext = activity.getApplicationContext();
    MAIN.post(() -> {
      if (activity.isFinishing() || activity.isDestroyed()) return;
      final String currentVersion = installedVersion(appContext);
      final AtomicReference<ReleaseInfo> pendingRef = new AtomicReference<>(null);
      final AlertDialog dialog =
          new AlertDialog.Builder(activity, android.R.style.Theme_DeviceDefault_Dialog_Alert)
              .setTitle("AstryxTube Updates (v" + currentVersion + ")")
              .setMessage("Checking " + GITHUB_REPO + " Releases…")
              .setPositiveButton("Check Again", null)
              .setNegativeButton("Close", null)
              .create();

      AstryxTubeUpdateReceiver.setCallback((status, msg) -> MAIN.post(() ->
          Toast.makeText(appContext, msg, Toast.LENGTH_LONG).show()));
      dialog.setOnDismissListener(d -> AstryxTubeUpdateReceiver.setCallback(null));
      dialog.show();

      final Button posBtn = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
      final Runnable[] runCheckHolder = new Runnable[1];

      final java.util.function.Consumer<ReleaseInfo> runDownload = release -> {
        posBtn.setEnabled(false);
        posBtn.setText("Downloading…");
        dialog.setMessage("Downloading " + release.apkName + "…");
        EXECUTOR.execute(() -> {
          try {
            File apk = downloadAndVerify(appContext, release, (done, total) -> {
              int pct = total > 0 ? (int) ((done * 100L) / total) : 0;
              MAIN.post(() -> {
                if (dialog.isShowing()) {
                  dialog.setMessage(
                      "Downloading " + release.apkName + " — " + pct + "% ("
                          + formatMb(done) + " / " + formatMb(total) + ")");
                }
              });
            });
            MAIN.post(() -> {
              if (!dialog.isShowing()) return;
              dialog.setMessage("Verified! Launching Android TV package installer…");
              try {
                installApk(appContext, apk);
              } catch (Exception e) {
                dialog.setMessage("Install failed: " + e.getMessage());
                posBtn.setEnabled(true);
                posBtn.setText("Retry Check");
                pendingRef.set(null);
              }
            });
          } catch (Exception e) {
            MAIN.post(() -> {
              if (!dialog.isShowing()) return;
              dialog.setMessage(e.getMessage() != null ? e.getMessage() : "Update download failed.");
              posBtn.setEnabled(true);
              posBtn.setText("Retry Check");
              pendingRef.set(null);
            });
          }
        });
      };

      runCheckHolder[0] = () -> {
        posBtn.setEnabled(false);
        posBtn.setText("Checking…");
        dialog.setMessage("Checking " + GITHUB_REPO + " Releases…");
        EXECUTOR.execute(() -> {
          try {
            ReleaseInfo found = checkLatest(currentVersion);
            MAIN.post(() -> {
              if (!dialog.isShowing()) return;
              posBtn.setEnabled(true);
              if (found == null) {
                pendingRef.set(null);
                dialog.setMessage("You're up to date (AstryxTube v" + currentVersion + ").");
                posBtn.setText("Check Again");
              } else {
                pendingRef.set(found);
                String notes = found.notes.length() > 360
                    ? found.notes.substring(0, 360) + "…"
                    : found.notes;
                dialog.setMessage(found.title + " (" + formatMb(found.apkSize) + ")\n\n" + notes);
                posBtn.setText("Download & Install");
              }
            });
          } catch (Exception e) {
            MAIN.post(() -> {
              if (!dialog.isShowing()) return;
              pendingRef.set(null);
              posBtn.setEnabled(true);
              posBtn.setText("Retry Check");
              dialog.setMessage(e.getMessage() != null ? e.getMessage() : "Could not reach GitHub.");
            });
          }
        });
      };

      posBtn.setOnClickListener(v -> {
        ReleaseInfo pending = pendingRef.get();
        if (pending != null) {
          runDownload.accept(pending);
        } else {
          runCheckHolder[0].run();
        }
      });

      runCheckHolder[0].run();
    });
  }

  private static ReleaseInfo checkLatest(String currentVersion) throws Exception {
    HttpURLConnection conn = null;
    try {
      conn = (HttpURLConnection) new URL(RELEASES_API_URL).openConnection();
      conn.setInstanceFollowRedirects(false);
      conn.setConnectTimeout(8000);
      conn.setReadTimeout(12000);
      conn.setRequestProperty("User-Agent", "AstryxTube/" + currentVersion);
      conn.setRequestProperty("Accept", "application/vnd.github+json");
      int code = conn.getResponseCode();
      if (code == 404) return null;
      if (code == 403) throw new IllegalStateException("GitHub API rate limit reached — try again shortly.");
      if (code < 200 || code >= 300) throw new IllegalStateException("GitHub HTTP " + code);

      ByteArrayOutputStream out = new ByteArrayOutputStream();
      try (InputStream in = conn.getInputStream()) {
        byte[] buf = new byte[16384];
        int total = 0;
        int n;
        while ((n = in.read(buf)) > 0) {
          total += n;
          if (total > 2 * 1024 * 1024) {
            throw new IllegalStateException("Release metadata exceeded size limit.");
          }
          out.write(buf, 0, n);
        }
      }
      JSONObject gh = new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8));
      String tag = gh.optString("tag_name", "").trim();
      if (tag.isEmpty()) return null;
      String cleanVer = (tag.startsWith("v") || tag.startsWith("V")) ? tag.substring(1) : tag;
      if (!isNewerVersion(currentVersion, cleanVer)) return null;

      JSONArray assets = gh.optJSONArray("assets");
      ReleaseInfo best = null;
      int bestScore = -1;
      if (assets != null) {
        for (int i = 0; i < assets.length(); i++) {
          JSONObject a = assets.optJSONObject(i);
          if (a == null) continue;
          String name = a.optString("name", "");
          String lower = name.toLowerCase(Locale.US);
          if (!lower.endsWith(".apk") || lower.contains("debug")) continue;
          String dlUrl = a.optString("browser_download_url", "");
          if (!isTrustedUpdateUrl(dlUrl)) continue;
          long size = a.optLong("size", 0L);
          if (size > MAX_APK_BYTES) continue;
          int score = (lower.contains("arm") && !lower.contains("arm64") ? 15 : 0)
              + (lower.contains("universal") ? 10 : 0)
              + (lower.contains("release") ? 2 : 0);
          if (score <= bestScore) continue;
          String digest = a.optString("digest", "").trim();
          String sha256 = "";
          if (digest.toLowerCase(Locale.US).startsWith("sha256:")) {
            String hex = digest.substring(7).toLowerCase(Locale.US);
            if (isValidSha256(hex)) sha256 = hex;
          }
          String title = gh.optString("name", "").trim();
          if (title.isEmpty()) title = "AstryxTube " + tag;
          String notes = gh.optString("body", "").trim();
          if (notes.isEmpty()) notes = "Performance improvements and bug fixes.";
          best = new ReleaseInfo(cleanVer, tag, title, notes, name, dlUrl, size, sha256);
          bestScore = score;
        }
      }
      if (best == null) {
        throw new IllegalStateException("Release " + tag + " found, but no release .apk is attached yet.");
      }
      return best;
    } finally {
      if (conn != null) conn.disconnect();
    }
  }

  private interface ProgressCallback {
    void onProgress(long downloaded, long total);
  }

  private static File downloadAndVerify(
      Context context, ReleaseInfo release, ProgressCallback callback) throws Exception {
    if (!isTrustedUpdateUrl(release.apkUrl)) {
      throw new IllegalStateException("Untrusted update download URL.");
    }
    if (release.apkSize > MAX_APK_BYTES) {
      throw new IllegalStateException("Update APK exceeds 120 MB safety limit.");
    }
    File cacheDir = context.getCacheDir();
    cacheDir.mkdirs();
    File partFile = new File(cacheDir, UPDATE_APK_NAME + ".part");
    File finalFile = new File(cacheDir, UPDATE_APK_NAME);

    String curUrl = release.apkUrl.trim();
    HttpURLConnection activeConn = null;
    try {
      int code = -1;
      for (int hop = 0; hop <= 5; hop++) {
        if (!isTrustedUpdateUrl(curUrl)) {
          throw new IllegalStateException("Untrusted redirect target during update download.");
        }
        HttpURLConnection c = (HttpURLConnection) new URL(curUrl).openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(12000);
        c.setReadTimeout(60000);
        c.setRequestProperty("User-Agent", "AstryxTube-Updater/1.0");
        code = c.getResponseCode();
        if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
          String loc = c.getHeaderField("Location");
          c.disconnect();
          if (loc == null || loc.trim().isEmpty()) {
            throw new IllegalStateException("Redirect missing Location header.");
          }
          curUrl = new URL(new URL(curUrl), loc.trim()).toString();
          continue;
        }
        activeConn = c;
        break;
      }
      if (activeConn == null || code < 200 || code >= 300) {
        throw new IllegalStateException("Update download failed with HTTP " + code + ".");
      }
      long cl = activeConn.getContentLengthLong();
      if (cl > MAX_APK_BYTES) {
        throw new IllegalStateException("Update APK exceeds 120 MB safety limit.");
      }
      long expectedLen = cl > 0 ? cl : release.apkSize;
      MessageDigest md = isValidSha256(release.sha256) ? MessageDigest.getInstance("SHA-256") : null;
      byte[] magic = new byte[4];
      int magicLen = 0;
      long downloaded = 0L;
      long lastReport = 0L;

      try (InputStream in = activeConn.getInputStream();
          FileOutputStream fos = new FileOutputStream(partFile)) {
        byte[] buf = new byte[32768];
        int n;
        while ((n = in.read(buf)) > 0) {
          if (magicLen < 4) {
            int take = Math.min(4 - magicLen, n);
            System.arraycopy(buf, 0, magic, magicLen, take);
            magicLen += take;
            if (magicLen == 4
                && (magic[0] != 'P' || magic[1] != 'K' || magic[2] != 3 || magic[3] != 4)) {
              partFile.delete();
              throw new IllegalStateException("Downloaded file is not a valid Android APK.");
            }
          }
          if (md != null) md.update(buf, 0, n);
          fos.write(buf, 0, n);
          downloaded += n;
          if (downloaded > MAX_APK_BYTES) {
            partFile.delete();
            throw new IllegalStateException("Downloaded APK exceeded 120 MB safety limit.");
          }
          if (downloaded - lastReport >= 128L * 1024L) {
            lastReport = downloaded;
            callback.onProgress(downloaded, Math.max(expectedLen, downloaded));
          }
        }
        fos.flush();
      }
      if (magicLen < 4 || downloaded < 100_000L) {
        partFile.delete();
        throw new IllegalStateException("Downloaded APK was unexpectedly small.");
      }
      if (release.apkSize > 0 && downloaded != release.apkSize) {
        partFile.delete();
        throw new IllegalStateException("Downloaded APK size mismatch.");
      }
      if (md != null) {
        String actualSha = toHex(md.digest());
        if (!actualSha.equalsIgnoreCase(release.sha256)) {
          partFile.delete();
          throw new IllegalStateException("APK SHA-256 digest mismatch — discarded.");
        }
      }
      if (!verifyMatchesInstalledCert(context, partFile)) {
        partFile.delete();
        throw new IllegalStateException("APK signing certificate does not match the installed app.");
      }
      callback.onProgress(downloaded, Math.max(expectedLen, downloaded));
      if (!partFile.renameTo(finalFile)) {
        finalFile.delete();
        if (!partFile.renameTo(finalFile)) {
          partFile.delete();
          throw new IllegalStateException("Could not finalize update APK.");
        }
      }
      return finalFile;
    } catch (Exception e) {
      partFile.delete();
      throw e;
    } finally {
      if (activeConn != null) activeConn.disconnect();
    }
  }

  private static Set<String> certDigests(PackageInfo info) throws Exception {
    Set<String> set = new HashSet<>();
    Signature[] sigs;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      SigningInfo si = info.signingInfo;
      if (si == null) return set;
      sigs = si.hasMultipleSigners() ? si.getApkContentsSigners() : si.getSigningCertificateHistory();
    } else {
      @SuppressWarnings("deprecation")
      Signature[] legacy = info.signatures;
      sigs = legacy;
    }
    if (sigs == null) return set;
    for (Signature s : sigs) {
      set.add(toHex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray())));
    }
    return set;
  }

  @SuppressWarnings("deprecation")
  private static boolean verifyMatchesInstalledCert(Context context, File apkFile) {
    try {
      PackageManager pm = context.getPackageManager();
      int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
          ? PackageManager.GET_SIGNING_CERTIFICATES
          : PackageManager.GET_SIGNATURES;
      PackageInfo installed = pm.getPackageInfo(context.getPackageName(), flags);
      PackageInfo archive = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), flags);
      if (archive == null || !context.getPackageName().equals(archive.packageName)) return false;
      Set<String> installedSet = certDigests(installed);
      Set<String> archiveSet = certDigests(archive);
      if (installedSet.isEmpty() || archiveSet.isEmpty()) return false;
      installedSet.retainAll(archiveSet);
      return !installedSet.isEmpty();
    } catch (Exception e) {
      return false;
    }
  }

  private static void installApk(Context context, File apkFile) throws Exception {
    PackageInstaller installer = context.getPackageManager().getPackageInstaller();
    PackageInstaller.SessionParams params =
        new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
    params.setAppPackageName(context.getPackageName());
    int sessionId = installer.createSession(params);
    try (PackageInstaller.Session session = installer.openSession(sessionId)) {
      try (InputStream in = new FileInputStream(apkFile);
          OutputStream out = session.openWrite("update.apk", 0, apkFile.length())) {
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) {
          out.write(buf, 0, n);
        }
        session.fsync(out);
      }
      Intent intent = new Intent(context, AstryxTubeUpdateReceiver.class);
      intent.setAction(AstryxTubeUpdateReceiver.ACTION_INSTALL_STATUS);
      int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
          ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE
          : PendingIntent.FLAG_UPDATE_CURRENT;
      PendingIntent pi = PendingIntent.getBroadcast(context, sessionId, intent, piFlags);
      session.commit(pi.getIntentSender());
    }
  }
}
