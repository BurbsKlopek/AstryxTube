package dev.cobalt.coat;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;
import java.io.File;

/** Receives PackageInstaller status callbacks for AstryxTube's in-app updater. */
public class AstryxTubeUpdateReceiver extends BroadcastReceiver {
  public static final String ACTION_INSTALL_STATUS =
      "com.astryxtv.tube.action.UPDATE_INSTALL_STATUS";

  public interface Callback {
    void onOutcome(int status, String message);
  }

  private static volatile Callback sCallback;

  public static void setCallback(Callback cb) {
    sCallback = cb;
  }

  @Override
  public void onReceive(Context context, Intent intent) {
    if (intent == null || !ACTION_INSTALL_STATUS.equals(intent.getAction())) return;
    int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
    String message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
    if (message == null) message = "";
    Callback cb = sCallback;
    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      Intent confirm;
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class);
      } else {
        @SuppressWarnings("deprecation")
        Intent legacy = intent.getParcelableExtra(Intent.EXTRA_INTENT);
        confirm = legacy;
      }
      if (confirm != null) {
        confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
          context.startActivity(confirm);
        } catch (Exception e) {
          if (cb != null) cb.onOutcome(PackageInstaller.STATUS_FAILURE, "Could not open install prompt");
        }
      }
    } else if (status == PackageInstaller.STATUS_SUCCESS) {
      new File(context.getCacheDir(), AstryxTubeUpdater.UPDATE_APK_NAME).delete();
      if (cb != null) cb.onOutcome(status, "AstryxTube updated");
    } else {
      new File(context.getCacheDir(), AstryxTubeUpdater.UPDATE_APK_NAME).delete();
      if (cb != null) {
        cb.onOutcome(status, message.isEmpty() ? "Install failed (" + status + ")" : message);
      }
    }
  }
}
