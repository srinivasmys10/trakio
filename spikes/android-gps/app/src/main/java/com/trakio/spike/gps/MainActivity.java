package com.trakio.spike.gps;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** M0 spike S2 control screen — THROWAWAY. Plain views, no AppCompat, no resources. */
public class MainActivity extends Activity {
    private static final int REQUEST_PERMISSIONS = 1;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private TextView status;
    private EditText label;
    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            render();
            handler.postDelayed(this, 1000L);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(16);
        column.setPadding(pad, dp(48), pad, dp(48));

        TextView title = new TextView(this);
        title.setText("Trakio M0 GPS spike (S2)");
        title.setTextSize(20f);
        column.addView(title);

        TextView hint = new TextView(this);
        hint.setText("Throwaway test app. Records raw fixes to a trace file. Grant PRECISE location "
                + "(\"While using the app\") — this app never asks for \"Allow all the time\".");
        column.addView(hint);

        label = new EditText(this);
        label.setHint("Label, e.g. Park loop 5 km / stationary 5 min");
        label.setInputType(InputType.TYPE_CLASS_TEXT);
        column.addView(label);

        column.addView(button("1. Request location + notification permission", v -> requestPermissionsForSpike()));
        column.addView(button("2a. Start — fused provider (Play services)", v -> start(RecorderService.MODE_FUSED)));
        column.addView(button("2b. Start — platform GPS provider (fallback)", v -> start(RecorderService.MODE_GPS)));
        column.addView(button("3. Stop", v -> stop()));
        column.addView(button("Battery optimisation settings", v -> openBatterySettings()));
        column.addView(button("App settings (precise location toggle)", v -> openAppSettings()));
        column.addView(button("S4: Map capture test in WebView", v -> startActivity(new Intent(this, MapCaptureActivity.class))));

        status = new TextView(this);
        status.setTypeface(Typeface.MONOSPACE);
        status.setTextIsSelectable(true);
        status.setPadding(0, dp(16), 0, 0);
        column.addView(status);

        ScrollView scroll = new ScrollView(this);
        scroll.addView(column);
        setContentView(scroll);
    }

    @Override
    protected void onResume() {
        super.onResume();
        handler.post(tick);
    }

    @Override
    protected void onPause() {
        handler.removeCallbacks(tick);
        super.onPause();
    }

    private Button button(String text, View.OnClickListener onClick) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setOnClickListener(onClick);
        return b;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private boolean granted(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private void requestPermissionsForSpike() {
        List<String> perms = new ArrayList<>(Arrays.asList(
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION));
        if (Build.VERSION.SDK_INT >= 33) perms.add(Manifest.permission.POST_NOTIFICATIONS);
        requestPermissions(perms.toArray(new String[0]), REQUEST_PERMISSIONS);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        render();
    }

    private void start(String mode) {
        if (!granted(Manifest.permission.ACCESS_FINE_LOCATION) && !granted(Manifest.permission.ACCESS_COARSE_LOCATION)) {
            RecorderService.statusLine = "Grant location permission first (button 1).";
            render();
            return;
        }
        if (RecorderService.running) {
            RecorderService.statusLine = "Already recording — stop first.";
            render();
            return;
        }
        Intent intent = new Intent(this, RecorderService.class)
                .setAction(RecorderService.ACTION_START)
                .putExtra(RecorderService.EXTRA_MODE, mode)
                .putExtra(RecorderService.EXTRA_LABEL, label.getText().toString().trim());
        startForegroundService(intent);
    }

    private void stop() {
        Intent intent = new Intent(this, RecorderService.class).setAction(RecorderService.ACTION_STOP);
        startService(intent);
    }

    private void openBatterySettings() {
        startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
    }

    private void openAppSettings() {
        startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", getPackageName(), null)));
    }

    private void render() {
        boolean fine = granted(Manifest.permission.ACCESS_FINE_LOCATION);
        boolean coarse = granted(Manifest.permission.ACCESS_COARSE_LOCATION);
        boolean background = granted("android.permission.ACCESS_BACKGROUND_LOCATION");
        PowerManager pm = getSystemService(PowerManager.class);
        boolean ignoring = pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
        StringBuilder sb = new StringBuilder();
        sb.append("Device: ").append(Build.MANUFACTURER).append(' ').append(Build.MODEL)
                .append(" · Android ").append(Build.VERSION.RELEASE).append(" (API ").append(Build.VERSION.SDK_INT).append(")\n");
        sb.append("Precise location: ").append(fine ? "YES" : coarse ? "NO — approximate only" : "not granted").append('\n');
        sb.append("Background location: ").append(background ? "granted (unexpected!)" : "not granted (expected)").append('\n');
        if (Build.VERSION.SDK_INT >= 33) {
            sb.append("Notifications: ").append(granted(Manifest.permission.POST_NOTIFICATIONS) ? "granted" : "not granted").append('\n');
        }
        sb.append("Ignoring battery optimisation: ").append(ignoring ? "yes" : "no (default — test this first)").append("\n\n");
        sb.append(RecorderService.statusLine).append("\n\n");
        File dir = new File(getFilesDir(), "traces");
        String[] files = dir.list();
        sb.append("Traces (newest last):\n");
        if (files == null || files.length == 0) {
            sb.append("  none yet\n");
        } else {
            Arrays.sort(files);
            for (String f : files) sb.append("  ").append(f).append('\n');
        }
        sb.append("\nPull a trace to your computer:\n  adb exec-out run-as ").append(getPackageName())
                .append(" cat files/traces/<name> > <name>\n");
        status.setText(sb.toString());
    }
}
