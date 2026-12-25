package com.trakio.spike.gps;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;

import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationAvailability;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.Locale;

/**
 * M0 spike S2 — THROWAWAY. A location-type foreground service that records raw fixes to a
 * JSONL trace while the screen is locked, WITHOUT ACCESS_BACKGROUND_LOCATION.
 * Production code (M5) will be a Kotlin Capacitor plugin with durable batches and recovery.
 */
public class RecorderService extends Service {
    static final String ACTION_START = "com.trakio.spike.gps.START";
    static final String ACTION_STOP = "com.trakio.spike.gps.STOP";
    static final String EXTRA_MODE = "mode";
    static final String EXTRA_LABEL = "label";
    static final String MODE_FUSED = "fused";
    static final String MODE_GPS = "gps";

    private static final String CHANNEL_ID = "recording";
    private static final int NOTIFICATION_ID = 42;
    private static final long HEARTBEAT_MS = 10_000L;

    /** Read by MainActivity's status view. Spike-only shortcut instead of a bound service. */
    static volatile String statusLine = "Idle";
    static volatile String lastTraceName = null;
    static volatile boolean running = false;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private TraceWriter writer;
    private long startElapsedNs;
    private String mode = MODE_FUSED;
    private String label = "";
    private FusedLocationProviderClient fused;
    private LocationCallback fusedCallback;
    private LocationManager locationManager;
    private LocationListener gpsListener;
    private SensorManager sensorManager;
    private SensorEventListener baroListener;
    private long lastBaroNs = 0L;
    private BroadcastReceiver screenReceiver;
    private Runnable heartbeat;
    private int fixCount = 0;
    private int mockCount = 0;
    private float lastAccuracy = -1f;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP.equals(action)) {
            stopRecording("user");
            return START_NOT_STICKY;
        }
        if (running) return START_NOT_STICKY;
        if (intent != null) {
            String m = intent.getStringExtra(EXTRA_MODE);
            if (m != null) mode = m;
            String l = intent.getStringExtra(EXTRA_LABEL);
            if (l != null) label = l;
        }
        // Must reach startForeground() quickly after startForegroundService().
        try {
            startInForeground();
        } catch (RuntimeException e) {
            // Android 14+ throws if location permission is missing when a location FGS starts.
            statusLine = "Could not start foreground service: " + e;
            stopSelf();
            return START_NOT_STICKY;
        }
        startRecording();
        // NOT_STICKY on purpose: if the OS kills the process we want to SEE it (no clean "stop").
        return START_NOT_STICKY;
    }

    private void startInForeground() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Run recording", NotificationManager.IMPORTANCE_LOW);
        nm.createNotificationChannel(channel);
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pending = PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notification = new Notification.Builder(this, CHANNEL_ID)
                .setContentTitle("Trakio GPS spike recording")
                .setContentText("Mode: " + mode + (label.isEmpty() ? "" : " · " + label))
                .setSmallIcon(android.R.drawable.ic_menu_mylocation)
                .setOngoing(true)
                .setContentIntent(pending)
                .build();
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void startRecording() {
        try {
            writer = TraceWriter.create(this, "android-" + mode);
        } catch (IOException e) {
            statusLine = "Could not open trace file: " + e.getMessage();
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return;
        }
        running = true;
        fixCount = 0;
        mockCount = 0;
        startElapsedNs = SystemClock.elapsedRealtimeNanos();
        lastTraceName = writer.name();
        writer.line(buildHeader());
        event("start", null);
        logBattery();
        registerScreenReceiver();
        startBarometer();
        if (MODE_FUSED.equals(mode) && playServicesAvailable()) {
            startFused();
        } else {
            if (MODE_FUSED.equals(mode)) event("fused_unavailable_fallback_gps", null);
            mode = MODE_GPS;
            startPlatformGps();
        }
        statusLine = "Recording (" + mode + ") — waiting for first fix";
        heartbeat = new Runnable() {
            @Override
            public void run() {
                if (!running) return;
                event("heartbeat", null);
                logBattery();
                writer.flush();
                handler.postDelayed(this, HEARTBEAT_MS);
            }
        };
        handler.postDelayed(heartbeat, HEARTBEAT_MS);
    }

    private JSONObject buildHeader() {
        JSONObject o = new JSONObject();
        try {
            o.put("type", "header");
            o.put("version", 1);
            o.put("spike", "S2");
            o.put("platform", "android");
            o.put("device", Build.MANUFACTURER + " " + Build.MODEL);
            o.put("sdk", Build.VERSION.SDK_INT);
            o.put("release", Build.VERSION.RELEASE);
            o.put("mode", mode);
            o.put("label", label);
            o.put("startWall", System.currentTimeMillis());
            o.put("preciseGranted", granted("android.permission.ACCESS_FINE_LOCATION"));
            o.put("coarseGranted", granted("android.permission.ACCESS_COARSE_LOCATION"));
            // Must be false: the spike's whole point is that background location is not needed.
            o.put("backgroundLocationGranted", granted("android.permission.ACCESS_BACKGROUND_LOCATION"));
            if (Build.VERSION.SDK_INT >= 33) o.put("notificationsGranted", granted("android.permission.POST_NOTIFICATIONS"));
            PowerManager pm = getSystemService(PowerManager.class);
            o.put("ignoringBatteryOptimizations", pm != null && pm.isIgnoringBatteryOptimizations(getPackageName()));
            o.put("powerSaveMode", pm != null && pm.isPowerSaveMode());
            o.put("playServices", playServicesAvailable());
            o.put("hasBarometer", getSystemService(SensorManager.class).getDefaultSensor(Sensor.TYPE_PRESSURE) != null);
        } catch (JSONException ignored) {
            // Spike: a missing header field is not fatal.
        }
        return o;
    }

    private boolean granted(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean playServicesAvailable() {
        try {
            return GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(this) == ConnectionResult.SUCCESS;
        } catch (RuntimeException e) {
            return false;
        }
    }

    @SuppressLint("MissingPermission")
    private void startFused() {
        fused = LocationServices.getFusedLocationProviderClient(this);
        LocationRequest request = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000L)
                .setMinUpdateIntervalMillis(1000L)
                .setMinUpdateDistanceMeters(0f)
                .setWaitForAccurateLocation(false)
                .setMaxUpdateDelayMillis(0L)
                .build();
        fusedCallback = new LocationCallback() {
            @Override
            public void onLocationResult(LocationResult result) {
                for (Location location : result.getLocations()) onFix(location, "fused");
            }

            @Override
            public void onLocationAvailability(LocationAvailability availability) {
                JSONObject extra = new JSONObject();
                try {
                    extra.put("available", availability.isLocationAvailable());
                } catch (JSONException ignored) {
                    // ignore
                }
                event("availability", extra);
            }
        };
        try {
            fused.requestLocationUpdates(request, fusedCallback, Looper.getMainLooper());
        } catch (SecurityException e) {
            event("security_exception", message(e));
        }
    }

    @SuppressLint("MissingPermission")
    private void startPlatformGps() {
        locationManager = getSystemService(LocationManager.class);
        gpsListener = new LocationListener() {
            @Override
            public void onLocationChanged(Location location) {
                onFix(location, "gps");
            }

            @Override
            public void onProviderEnabled(String provider) {
                event("provider_enabled", null);
            }

            @Override
            public void onProviderDisabled(String provider) {
                event("provider_disabled", null);
            }

            // Still abstract on API 26–28 at runtime, so it must be implemented.
            @SuppressWarnings("deprecation")
            public void onStatusChanged(String provider, int status, Bundle extras) {
                // unused
            }
        };
        try {
            locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, gpsListener, Looper.getMainLooper());
        } catch (SecurityException | IllegalArgumentException e) {
            event("gps_request_failed", message(e));
        }
    }

    @SuppressWarnings("deprecation")
    private void onFix(Location l, String provider) {
        if (!running || writer == null) return;
        JSONObject o = new JSONObject();
        boolean mock = Build.VERSION.SDK_INT >= 31 ? l.isMock() : l.isFromMockProvider();
        try {
            o.put("type", "fix");
            // Monotonic clock: the fix's own elapsed-realtime stamp, relative to the start.
            o.put("t_ms", (l.getElapsedRealtimeNanos() - startElapsedNs) / 1_000_000L);
            o.put("rx_ms", (SystemClock.elapsedRealtimeNanos() - startElapsedNs) / 1_000_000L);
            o.put("wall", l.getTime());
            o.put("lat", l.getLatitude());
            o.put("lon", l.getLongitude());
            if (l.hasAccuracy()) o.put("acc", l.getAccuracy());
            if (l.hasSpeed()) o.put("speed", l.getSpeed());
            if (l.hasSpeedAccuracy()) o.put("speedAcc", l.getSpeedAccuracyMetersPerSecond());
            if (l.hasBearing()) o.put("bearing", l.getBearing());
            if (l.hasAltitude()) o.put("altEllipsoid", l.getAltitude());
            if (Build.VERSION.SDK_INT >= 34 && l.hasMslAltitude()) o.put("alt", l.getMslAltitudeMeters());
            if (l.hasVerticalAccuracy()) o.put("vAcc", l.getVerticalAccuracyMeters());
            o.put("mock", mock);
            o.put("provider", provider);
        } catch (JSONException ignored) {
            return;
        }
        writer.line(o);
        fixCount++;
        if (mock) mockCount++;
        if (l.hasAccuracy()) lastAccuracy = l.getAccuracy();
        long elapsedS = (SystemClock.elapsedRealtimeNanos() - startElapsedNs) / 1_000_000_000L;
        statusLine = String.format(Locale.US, "Recording (%s) — %d fixes in %ds · accuracy %.1f m · mock %d",
                mode, fixCount, elapsedS, lastAccuracy, mockCount);
    }

    private void startBarometer() {
        sensorManager = getSystemService(SensorManager.class);
        Sensor pressure = sensorManager.getDefaultSensor(Sensor.TYPE_PRESSURE);
        if (pressure == null) {
            event("baro_unavailable", null);
            return;
        }
        baroListener = new SensorEventListener() {
            @Override
            public void onSensorChanged(SensorEvent e) {
                long now = SystemClock.elapsedRealtimeNanos();
                if (now - lastBaroNs < 1_000_000_000L || writer == null) return;
                lastBaroNs = now;
                JSONObject o = new JSONObject();
                try {
                    o.put("type", "baro");
                    o.put("t_ms", (now - startElapsedNs) / 1_000_000L);
                    o.put("hPa", e.values[0]);
                } catch (JSONException ignored) {
                    return;
                }
                writer.line(o);
            }

            @Override
            public void onAccuracyChanged(Sensor sensor, int accuracy) {
                // unused
            }
        };
        sensorManager.registerListener(baroListener, pressure, SensorManager.SENSOR_DELAY_NORMAL);
    }

    private void registerScreenReceiver() {
        screenReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                event(Intent.ACTION_SCREEN_OFF.equals(intent.getAction()) ? "screen_off" : "screen_on", null);
                writer.flush();
            }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(screenReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(screenReceiver, filter);
        }
    }

    private void logBattery() {
        BatteryManager bm = getSystemService(BatteryManager.class);
        if (bm == null) return;
        JSONObject extra = new JSONObject();
        try {
            extra.put("pct", bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY));
            extra.put("charging", bm.isCharging());
        } catch (JSONException ignored) {
            return;
        }
        event("battery", extra);
    }

    private JSONObject message(Exception e) {
        JSONObject extra = new JSONObject();
        try {
            extra.put("message", String.valueOf(e));
        } catch (JSONException ignored) {
            // ignore
        }
        return extra;
    }

    private void event(String name, JSONObject extra) {
        if (writer == null) return;
        JSONObject o = extra != null ? extra : new JSONObject();
        try {
            o.put("type", "event");
            o.put("t_ms", (SystemClock.elapsedRealtimeNanos() - startElapsedNs) / 1_000_000L);
            o.put("name", name);
        } catch (JSONException ignored) {
            return;
        }
        writer.line(o);
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // User swiped the app away from Recents. Keep recording; note it in the trace.
        event("task_removed", null);
        if (writer != null) writer.flush();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onTrimMemory(int level) {
        JSONObject extra = new JSONObject();
        try {
            extra.put("level", level);
        } catch (JSONException ignored) {
            // ignore
        }
        event("trim_memory", extra);
        super.onTrimMemory(level);
    }

    private void stopRecording(String reason) {
        if (running) {
            handler.removeCallbacksAndMessages(null);
            if (fused != null && fusedCallback != null) fused.removeLocationUpdates(fusedCallback);
            if (locationManager != null && gpsListener != null) locationManager.removeUpdates(gpsListener);
            if (sensorManager != null && baroListener != null) sensorManager.unregisterListener(baroListener);
            if (screenReceiver != null) {
                try {
                    unregisterReceiver(screenReceiver);
                } catch (IllegalArgumentException ignored) {
                    // not registered
                }
            }
            logBattery();
            JSONObject extra = new JSONObject();
            try {
                extra.put("reason", reason);
                extra.put("fixes", fixCount);
            } catch (JSONException ignored) {
                // ignore
            }
            event("stop", extra);
            writer.close();
            running = false;
            statusLine = String.format(Locale.US, "Stopped (%s). %d fixes saved to %s", reason, fixCount, lastTraceName);
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (running) stopRecording("service_destroyed");
        super.onDestroy();
    }
}
