package com.trakio.app.run;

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

import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;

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

import java.io.BufferedWriter;
import java.io.IOException;
import java.util.List;

/**
 * Milestone M5: a {@code location}-type foreground service that owns GPS while
 * Trakio records a run, so recording continues with the screen locked and the
 * WebView suspended. No ACCESS_BACKGROUND_LOCATION: the service is started from
 * the visible app with while-in-use access (PLAN.md §3.5.4, §3.7).
 *
 * Modes: PREVIEW (warm-up on the record screen; fixes kept in memory only) and
 * RECORD (fixes timed on the monotonic clock from the session start, kept in
 * memory and appended to app-private storage). The JS recorder reads them with
 * {@link RunRecorderPlugin#readSamples} and stays the single state machine for
 * pauses, splits and saving.
 *
 * START_NOT_STICKY: Android 14 does not let a location service restart itself
 * from the background, so if the OS kills the process the app offers recovery
 * from the saved file next time it opens, and the lost time becomes a gap.
 *
 * Milestone M6 additions: the barometer (~1 Hz, {@code <id>.baro.jsonl}) for
 * elevation; an event log ({@code <id>.events.jsonl}: screen, power saver,
 * Doze, Location switch, fused availability, battery, heartbeat, swipe-away,
 * stop) that explains coverage gaps in field tests; a "Location is off"
 * notification; and, in field-test mode only, the screen-off batching
 * experiment. Events and barometer are recorded for every run (a few KB);
 * they are only kept after the run in field-test mode ({@link Diagnostics}).
 */
public class RunRecorderService extends Service {
    static final String ACTION_PREVIEW = "com.trakio.app.run.PREVIEW";
    static final String ACTION_RECORD = "com.trakio.app.run.RECORD";
    static final String ACTION_STOP = "com.trakio.app.run.STOP";
    static final String EXTRA_SESSION_ID = "sessionId";
    static final String EXTRA_STARTED_AT_WALL = "startedAtWall";
    /** With ACTION_STOP: also delete this session's files. */
    static final String EXTRA_CLEAR_SESSION = "clearSession";

    private static final String CHANNEL_ID = "run_recording";
    private static final int NOTIFICATION_ID = 7301;
    private static final int FLUSH_EVERY = 5;
    private static final int PREVIEW_KEEP = 30;
    private static final long BARO_EVERY_MS = 1000L;
    private static final long HEARTBEAT_MS = 60_000L;
    private static final long BATTERY_EVERY_MS = 5 * 60_000L;
    private static final long SCREEN_OFF_MAX_DELAY_MS = 5000L;

    private FusedLocationProviderClient fused;
    private LocationCallback fusedCallback;
    private LocationManager locationManager;
    private LocationListener gpsListener;
    private boolean updatesRunning = false;
    private BufferedWriter writer;
    private int pendingLines = 0;
    private BufferedWriter baroWriter;
    private int pendingBaro = 0;
    private BufferedWriter eventsWriter;

    private SensorManager sensorManager;
    private SensorEventListener baroListener;
    private long lastBaroElapsedMs = -1;
    private BroadcastReceiver systemReceiver;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable heartbeat;
    private int lastBatteryPct = -1;
    private long lastBatteryEventMs = -1;
    private long fusedMaxDelayMs = 0L;
    private boolean screenOn = true;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (action == null || ACTION_STOP.equals(action)) {
            shutdown(intent != null ? intent.getStringExtra(EXTRA_CLEAR_SESSION) : null);
            return START_NOT_STICKY;
        }
        boolean record = ACTION_RECORD.equals(action);
        String sessionId = record ? intent.getStringExtra(EXTRA_SESSION_ID) : null;
        long startedAtWall = record ? intent.getLongExtra(EXTRA_STARTED_AT_WALL, System.currentTimeMillis()) : 0;
        // Must reach startForeground() within seconds of startForegroundService().
        if (!enterForeground()) {
            markStartFailure(sessionId, RecorderState.lastError != null ? RecorderState.lastError : "Could not start recording.");
            return START_NOT_STICKY;
        }
        if (record) {
            if (!RecordingFiles.isSafeId(sessionId)) {
                synchronized (RecorderState.LOCK) { RecorderState.lastError = "invalid session id"; }
                markStartFailure(sessionId, "invalid session id");
                shutdown(null);
                return START_NOT_STICKY;
            }
            boolean conflict;
            synchronized (RecorderState.LOCK) {
                conflict = RecorderState.RECORDING.equals(RecorderState.mode) && !sessionId.equals(RecorderState.sessionId);
                if (conflict) RecorderState.lastError = "another recording is already active";
            }
            if (conflict) {
                // Never replace an active session: leave it recording untouched.
                markStartFailure(sessionId, "Another recording is already active.");
                return START_NOT_STICKY;
            }
            if (!beginRecording(sessionId, startedAtWall)) {
                String error;
                synchronized (RecorderState.LOCK) {
                    error = RecorderState.lastError != null ? RecorderState.lastError : "Could not start recording.";
                }
                markStartFailure(sessionId, error);
                shutdown(null);
                return START_NOT_STICKY;
            }
        } else {
            synchronized (RecorderState.LOCK) {
                if (!RecorderState.RECORDING.equals(RecorderState.mode)) RecorderState.mode = RecorderState.PREVIEW;
            }
        }
        startMonitors();
        if (!startLocationUpdates()) {
            String error;
            synchronized (RecorderState.LOCK) {
                error = RecorderState.lastError != null ? RecorderState.lastError : "Could not start GPS.";
            }
            markStartFailure(sessionId, error);
            shutdown(null);
            return START_NOT_STICKY;
        }
        if (record) startBarometer();
        updateNotification();
        if (record) markStartSuccess(sessionId);
        return START_NOT_STICKY;
    }

    private void markStartSuccess(String sessionId) {
        synchronized (RecorderState.LOCK) {
            if (sessionId != null && sessionId.equals(RecorderState.pendingStartSessionId)
                    && RecorderState.pendingStartOk == null) {
                RecorderState.pendingStartOk = true;
                RecorderState.pendingStartProvider = RecorderState.provider;
            }
        }
    }

    private void markStartFailure(String sessionId, String error) {
        synchronized (RecorderState.LOCK) {
            if (sessionId == null || !sessionId.equals(RecorderState.pendingStartSessionId)) return;
            if (RecorderState.pendingStartOk != null) return;
            RecorderState.pendingStartOk = false;
            RecorderState.pendingStartError = error;
        }
    }

    private void markAnyPendingStartFailure(String error) {
        synchronized (RecorderState.LOCK) {
            if (RecorderState.pendingStartSessionId == null || RecorderState.pendingStartOk != null) return;
            RecorderState.pendingStartOk = false;
            RecorderState.pendingStartError = error;
        }
    }

    // ─── Foreground notification ──────────────────────────────────────────────

    private Notification buildNotification() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null && nm.getNotificationChannel(CHANNEL_ID) == null) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Run recording", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Shown while Trakio is recording a run");
            channel.setShowBadge(false);
            nm.createNotificationChannel(channel);
        }
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (open == null) open = new Intent();
        open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pending = PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        boolean recording;
        long startedAtWall;
        boolean locationOn;
        synchronized (RecorderState.LOCK) {
            recording = RecorderState.RECORDING.equals(RecorderState.mode);
            startedAtWall = RecorderState.startedAtWall;
            locationOn = RecorderState.locationEnabled;
        }
        String title = !locationOn ? "Location is off" : recording ? "Recording run" : "Getting GPS ready";
        String text = !locationOn
                ? "Turn Location on to keep recording your route. Time without GPS isn't counted."
                : recording ? "Trakio is recording your route. Tap to open." : "Trakio is finding your location.";
        Notification.Builder b = new Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_menu_mylocation)
                .setContentTitle(title)
                .setContentText(text)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_SERVICE)
                .setContentIntent(pending);
        if (recording) b.setUsesChronometer(true).setShowWhen(true).setWhen(startedAtWall);
        return b.build();
    }

    private boolean enterForeground() {
        try {
            Notification n = buildNotification();
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NOTIFICATION_ID, n);
            }
            return true;
        } catch (RuntimeException e) {
            // Android 14+ refuses a location service without location permission or from the background.
            synchronized (RecorderState.LOCK) { RecorderState.lastError = "foreground service refused: " + e.getClass().getSimpleName(); }
            stopSelf();
            return false;
        }
    }

    private void updateNotification() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) {
            try {
                nm.notify(NOTIFICATION_ID, buildNotification());
            } catch (RuntimeException ignored) {
                // Notification permission denied: the service keeps running without it.
            }
        }
    }

    // ─── Recording session ────────────────────────────────────────────────────

    private boolean beginRecording(String sessionId, long startedAtWall) {
        boolean resumed;
        synchronized (RecorderState.LOCK) {
            if (RecorderState.RECORDING.equals(RecorderState.mode)) {
                return sessionId.equals(RecorderState.sessionId);
            }
            closeWriter();
            RecorderState.fixes.clear();
            RecorderState.preview.clear();
            // Resuming after the process died: carry on in the same file.
            RecordingFiles.Meta existing = RecordingFiles.readMeta(this);
            resumed = existing != null && existing.sessionId.equals(sessionId);
            if (resumed) {
                RecorderState.fixes.addAll(RecordingFiles.readFixes(this, sessionId));
            }
            RecorderState.sessionId = sessionId;
            RecorderState.startedAtWall = startedAtWall;
            // Session time is anchored to the wall-clock start, exactly as the JS recorder anchors it.
            long sinceStartMs = Math.max(0L, System.currentTimeMillis() - startedAtWall);
            RecorderState.startElapsedNs = SystemClock.elapsedRealtimeNanos() - sinceStartMs * 1_000_000L;
            RecorderState.mode = RecorderState.RECORDING;
            RecorderState.lastError = null;
            if (!RecordingFiles.writeMeta(this, new RecordingFiles.Meta(sessionId, startedAtWall))) {
                RecorderState.lastError = "could not save recording state";
                RecorderState.mode = RecorderState.IDLE;
                RecorderState.sessionId = null;
                return false;
            }
            RecorderState.baro.clear();
            RecorderState.hr.clear();
            if (resumed) {
                RecorderState.baro.addAll(RecordingFiles.readBaro(this, sessionId));
                RecorderState.hr.addAll(RecordingFiles.readHr(this, sessionId));
            }
            try {
                writer = RecordingFiles.openAppend(this, sessionId);
            } catch (IOException e) {
                writer = null;
                RecorderState.lastError = "could not open recording file";
                RecorderState.mode = RecorderState.IDLE;
                RecorderState.sessionId = null;
                // A brand-new session must not leave active.json pointing at a
                // failed recording; a resumed session's marker still protects its data.
                if (!resumed) RecordingFiles.clearMeta(this, sessionId);
                return false;
            }
            try {
                baroWriter = RecordingFiles.openAppend(RecordingFiles.baroFile(this, sessionId));
                eventsWriter = RecordingFiles.openAppend(RecordingFiles.eventsFile(this, sessionId));
            } catch (IOException e) {
                baroWriter = null;
                eventsWriter = null;
            }
            try {
                RecorderState.hrWriter = RecordingFiles.openAppend(RecordingFiles.hrFile(this, sessionId));
            } catch (IOException e) {
                RecorderState.hrWriter = null;
            }
        }
        JSONObject info = sessionInfo(startedAtWall);
        synchronized (RecorderState.LOCK) { RecorderState.sessionInfo = info.toString(); }
        event("session_start", info);
        lastBatteryEventMs = -1;
        logBattery(true);
        return true;
    }

    /** Permissions, power state and device facts at Start (also the diagnostics export header). */
    private JSONObject sessionInfo(long startedAtWall) {
        JSONObject o;
        try {
            o = Diagnostics.deviceInfo();
            PowerManager pm = getSystemService(PowerManager.class);
            o.put("startedAtWall", startedAtWall);
            o.put("preciseGranted", ContextCompat.checkSelfPermission(this, android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED);
            o.put("backgroundLocationGranted", false);
            o.put("ignoringBatteryOptimizations", pm != null && pm.isIgnoringBatteryOptimizations(getPackageName()));
            o.put("powerSaveMode", pm != null && pm.isPowerSaveMode());
            o.put("backgroundRestricted", RunRecorderPlugin.backgroundRestricted(this));
            o.put("hasBarometer", pressureSensor() != null);
            o.put("batchScreenOff", Diagnostics.batchScreenOff(this));
            o.put("fieldTestMode", Diagnostics.fieldTestMode(this));
            synchronized (RecorderState.LOCK) { o.put("mode", RecorderState.provider); }
        } catch (JSONException e) {
            o = new JSONObject();
        }
        return o;
    }

    // ─── Event log (M6) ───────────────────────────────────────────────────────

    private long sessionNowMs() {
        return Math.round((SystemClock.elapsedRealtimeNanos() - RecorderState.startElapsedNs) / 1_000_000.0);
    }

    /** Appends {"type":"event","t_ms":…,"name":…, …extra} while recording. */
    private void event(String name, JSONObject extra) {
        synchronized (RecorderState.LOCK) {
            if (eventsWriter == null || !RecorderState.RECORDING.equals(RecorderState.mode)) return;
            try {
                JSONObject o = extra != null ? new JSONObject(extra.toString()) : new JSONObject();
                o.put("type", "event");
                o.put("t_ms", Math.max(0L, sessionNowMs()));
                o.put("name", name);
                eventsWriter.write(o.toString());
                eventsWriter.write('\n');
                eventsWriter.flush();
            } catch (IOException | JSONException ignored) {
                // Diagnostics only.
            }
        }
    }

    private static JSONObject obj(String key, Object value) {
        JSONObject o = new JSONObject();
        try {
            o.put(key, value);
        } catch (JSONException ignored) {
            // only non-finite numbers throw
        }
        return o;
    }

    private void logBattery(boolean force) {
        Intent battery = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (battery == null) return;
        int level = battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale = battery.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
        if (level < 0 || scale <= 0) return;
        int pct = Math.round(level * 100f / scale);
        long now = SystemClock.elapsedRealtime();
        boolean due = force || pct != lastBatteryPct || lastBatteryEventMs < 0 || now - lastBatteryEventMs >= BATTERY_EVERY_MS;
        if (!due) return;
        int status = battery.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
        boolean charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL;
        JSONObject o = obj("pct", pct);
        try {
            o.put("charging", charging);
            o.put("tempC", battery.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) / 10.0);
        } catch (JSONException ignored) {
            // ignore
        }
        event("battery", o);
        lastBatteryPct = pct;
        lastBatteryEventMs = now;
    }

    private void checkLocationEnabled(boolean log) {
        LocationManager lm = getSystemService(LocationManager.class);
        boolean enabled = lm == null || LocationManagerCompat.isLocationEnabled(lm);
        boolean changed;
        synchronized (RecorderState.LOCK) {
            changed = RecorderState.locationEnabled != enabled;
            RecorderState.locationEnabled = enabled;
        }
        if (changed) {
            if (log) event(enabled ? "location_on" : "location_off", null);
            updateNotification();
        }
    }

    private void startMonitors() {
        if (systemReceiver != null) return;
        PowerManager pm = getSystemService(PowerManager.class);
        screenOn = pm == null || pm.isInteractive();
        checkLocationEnabled(false);
        systemReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                String a = intent.getAction();
                if (a == null) return;
                PowerManager p = getSystemService(PowerManager.class);
                switch (a) {
                    case Intent.ACTION_SCREEN_ON:
                        screenOn = true;
                        event("screen_on", null);
                        applyBatching();
                        break;
                    case Intent.ACTION_SCREEN_OFF:
                        screenOn = false;
                        event("screen_off", null);
                        applyBatching();
                        break;
                    case PowerManager.ACTION_POWER_SAVE_MODE_CHANGED:
                        event(p != null && p.isPowerSaveMode() ? "power_save_on" : "power_save_off", null);
                        break;
                    case PowerManager.ACTION_DEVICE_IDLE_MODE_CHANGED:
                        event(p != null && p.isDeviceIdleMode() ? "device_idle_on" : "device_idle_off", null);
                        break;
                    case LocationManager.PROVIDERS_CHANGED_ACTION:
                        checkLocationEnabled(true);
                        break;
                    case Intent.ACTION_BATTERY_CHANGED:
                        logBattery(false);
                        break;
                    default:
                        break;
                }
            }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(Intent.ACTION_SCREEN_ON);
        filter.addAction(Intent.ACTION_SCREEN_OFF);
        filter.addAction(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED);
        filter.addAction(PowerManager.ACTION_DEVICE_IDLE_MODE_CHANGED);
        filter.addAction(LocationManager.PROVIDERS_CHANGED_ACTION);
        filter.addAction(Intent.ACTION_BATTERY_CHANGED);
        // System broadcasts only; not exported to other apps.
        ContextCompat.registerReceiver(this, systemReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        heartbeat = new Runnable() {
            @Override
            public void run() {
                int count;
                synchronized (RecorderState.LOCK) { count = RecorderState.fixes.size(); }
                event("heartbeat", obj("fixes", count));
                logBattery(false);
                checkLocationEnabled(true);
                handler.postDelayed(this, HEARTBEAT_MS);
            }
        };
        handler.postDelayed(heartbeat, HEARTBEAT_MS);
    }

    private void stopMonitors() {
        if (systemReceiver != null) {
            try {
                unregisterReceiver(systemReceiver);
            } catch (IllegalArgumentException ignored) {
                // not registered
            }
            systemReceiver = null;
        }
        if (heartbeat != null) handler.removeCallbacks(heartbeat);
        heartbeat = null;
    }

    // ─── Barometer (M6, PLAN §3.5.4) ──────────────────────────────────────────

    private Sensor pressureSensor() {
        SensorManager sm = getSystemService(SensorManager.class);
        return sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_PRESSURE);
    }

    private void startBarometer() {
        if (baroListener != null) return;
        Sensor sensor = pressureSensor();
        if (sensor == null) return;
        sensorManager = getSystemService(SensorManager.class);
        lastBaroElapsedMs = -1;
        baroListener = new SensorEventListener() {
            @Override
            public void onSensorChanged(SensorEvent e) {
                long now = SystemClock.elapsedRealtime();
                if (lastBaroElapsedMs >= 0 && now - lastBaroElapsedMs < BARO_EVERY_MS) return;
                if (e.values == null || e.values.length == 0) return;
                double hPa = e.values[0];
                if (hPa < 300 || hPa > 1100) return;
                lastBaroElapsedMs = now;
                onBaro(hPa);
            }

            @Override
            public void onAccuracyChanged(Sensor sensor, int accuracy) {
                // nothing
            }
        };
        if (sensorManager == null || !sensorManager.registerListener(baroListener, sensor, 1_000_000)) {
            // Don't keep a listener that was never registered (otherwise a retry is skipped).
            baroListener = null;
            sensorManager = null;
        }
    }

    private void stopBarometer() {
        if (sensorManager != null && baroListener != null) sensorManager.unregisterListener(baroListener);
        sensorManager = null;
        baroListener = null;
    }

    private void onBaro(double hPa) {
        synchronized (RecorderState.LOCK) {
            if (!RecorderState.RECORDING.equals(RecorderState.mode)) return;
            long tMs = sessionNowMs();
            List<double[]> list = RecorderState.baro;
            if (tMs < 0 || (!list.isEmpty() && tMs <= list.get(list.size() - 1)[0])) return;
            list.add(new double[] { tMs, hPa });
            if (baroWriter == null) return;
            try {
                JSONObject o = new JSONObject();
                o.put("type", "baro");
                o.put("t_ms", tMs);
                o.put("hPa", Math.round(hPa * 100.0) / 100.0);
                baroWriter.write(o.toString());
                baroWriter.write('\n');
                if (++pendingBaro >= 10) {
                    baroWriter.flush();
                    pendingBaro = 0;
                }
            } catch (IOException | JSONException ignored) {
                // The in-memory copy still has it.
            }
        }
    }

    private void onLocation(Location location) {
        Fix fix = Fix.from(location);
        synchronized (RecorderState.LOCK) {
            if (RecorderState.RECORDING.equals(RecorderState.mode)) {
                long tMs = Math.round((location.getElapsedRealtimeNanos() - RecorderState.startElapsedNs) / 1_000_000.0);
                if (tMs < 0) return;
                List<Fix> list = RecorderState.fixes;
                if (!list.isEmpty() && tMs <= list.get(list.size() - 1).tMs) return;
                fix.tMs = tMs;
                list.add(fix);
                writeLine(fix);
            } else if (RecorderState.PREVIEW.equals(RecorderState.mode)) {
                fix.seq = ++RecorderState.previewSeq;
                RecorderState.preview.addLast(fix);
                while (RecorderState.preview.size() > PREVIEW_KEEP) RecorderState.preview.removeFirst();
            }
        }
    }

    private void writeLine(Fix fix) {
        if (writer == null) return;
        try {
            writer.write(fix.toJson().toString());
            writer.write('\n');
            if (++pendingLines >= FLUSH_EVERY) {
                writer.flush();
                pendingLines = 0;
            }
        } catch (IOException ignored) {
            // The in-memory copy still has the fix.
        }
    }

    private void closeWriter() {
        closeQuietly(writer);
        closeQuietly(baroWriter);
        closeQuietly(eventsWriter);
        closeQuietly(RecorderState.hrWriter);
        writer = null;
        baroWriter = null;
        eventsWriter = null;
        RecorderState.hrWriter = null;
        pendingLines = 0;
        pendingBaro = 0;
    }

    private static void closeQuietly(BufferedWriter w) {
        if (w == null) return;
        try {
            w.flush();
            w.close();
        } catch (IOException ignored) {
            // ignore
        }
    }

    // ─── Location providers ───────────────────────────────────────────────────

    private boolean playServicesAvailable() {
        try {
            return GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(this) == ConnectionResult.SUCCESS;
        } catch (RuntimeException e) {
            return false;
        }
    }

    @SuppressLint("MissingPermission")
    private boolean startLocationUpdates() {
        if (updatesRunning) return true;
        try {
            if (playServicesAvailable()) {
                fused = LocationServices.getFusedLocationProviderClient(this);
                fusedCallback = new LocationCallback() {
                    @Override
                    public void onLocationResult(LocationResult result) {
                        for (Location l : result.getLocations()) onLocation(l);
                    }

                    @Override
                    public void onLocationAvailability(LocationAvailability availability) {
                        event("fused_availability", obj("available", availability.isLocationAvailable()));
                    }
                };
                final LocationCallback expectedCallback = fusedCallback;
                fusedMaxDelayMs = wantedMaxDelay();
                fused.requestLocationUpdates(fusedRequest(fusedMaxDelayMs), expectedCallback, Looper.getMainLooper())
                        .addOnSuccessListener(v -> {
                            synchronized (RecorderState.LOCK) {
                                // A failed/stopped session's late callback must not touch a newer one.
                                if (fusedCallback != expectedCallback) return;
                                event("provider", obj("provider", "fused"));
                                if (RecorderState.RECORDING.equals(RecorderState.mode)
                                        && "fused".equals(RecorderState.provider)) {
                                    RecorderState.pendingStartProvider = "fused";
                                }
                            }
                        })
                        .addOnFailureListener(e -> onLocationStartFailed("fused", e, expectedCallback));
                synchronized (RecorderState.LOCK) { RecorderState.provider = "fused"; }
            } else {
                // No Google Play services (e.g. Huawei): the platform GPS provider.
                locationManager = getSystemService(LocationManager.class);
                gpsListener = new LocationListener() {
                    @Override
                    public void onLocationChanged(Location location) {
                        onLocation(location);
                    }

                    @Override
                    public void onProviderEnabled(String provider) {
                        checkLocationEnabled(true);
                    }

                    @Override
                    public void onProviderDisabled(String provider) {
                        checkLocationEnabled(true);
                    }

                    // Still abstract on API 26–28 at runtime.
                    @SuppressWarnings("deprecation")
                    public void onStatusChanged(String provider, int status, Bundle extras) {
                        // nothing
                    }
                };
                locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, gpsListener, Looper.getMainLooper());
                synchronized (RecorderState.LOCK) { RecorderState.provider = "gps"; }
                event("provider", obj("provider", "gps"));
            }
            updatesRunning = true;
            return true;
        } catch (SecurityException | IllegalArgumentException e) {
            synchronized (RecorderState.LOCK) { RecorderState.lastError = "location updates refused: " + e.getClass().getSimpleName(); }
            return false;
        }
    }

    /** Fused request failed asynchronously (Play services error, location off, quota): stop and report. */
    private void onLocationStartFailed(String provider, Exception e, LocationCallback expectedCallback) {
        String message = "location updates failed: " + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
        boolean active;
        synchronized (RecorderState.LOCK) {
            if (fusedCallback != expectedCallback) return;
            RecorderState.lastError = message;
            if (provider.equals(RecorderState.provider)) updatesRunning = false;
            active = !RecorderState.IDLE.equals(RecorderState.mode);
        }
        if (!active) return;
        markAnyPendingStartFailure(message);
        handler.post(() -> {
            boolean stop;
            synchronized (RecorderState.LOCK) {
                stop = fusedCallback == expectedCallback && !RecorderState.IDLE.equals(RecorderState.mode);
            }
            if (stop) shutdown(null);
        });
    }

    private static LocationRequest fusedRequest(long maxDelayMs) {
        return new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000L)
                .setMinUpdateIntervalMillis(1000L)
                .setMinUpdateDistanceMeters(0f)
                .setWaitForAccurateLocation(false)
                .setMaxUpdateDelayMillis(maxDelayMs)
                .build();
    }

    /** 0 (no batching) except for the field-test experiment while recording with the screen off. */
    private long wantedMaxDelay() {
        boolean recording;
        synchronized (RecorderState.LOCK) { recording = RecorderState.RECORDING.equals(RecorderState.mode); }
        return recording && !screenOn && Diagnostics.batchScreenOff(this) ? SCREEN_OFF_MAX_DELAY_MS : 0L;
    }

    @SuppressLint("MissingPermission")
    private void applyBatching() {
        if (fused == null || fusedCallback == null) return;
        long wanted = wantedMaxDelay();
        if (wanted == fusedMaxDelayMs) return;
        try {
            // Re-requesting with the same callback replaces the request.
            fused.requestLocationUpdates(fusedRequest(wanted), fusedCallback, Looper.getMainLooper())
                    .addOnSuccessListener(v -> {
                        fusedMaxDelayMs = wanted;
                        event("batching", obj("maxDelayMs", wanted));
                    })
                    .addOnFailureListener(e -> {
                        // Keep the previous request's batching; just record why it didn't change.
                        synchronized (RecorderState.LOCK) {
                            RecorderState.lastError = "batching update failed: " + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
                        }
                    });
        } catch (SecurityException | IllegalArgumentException ignored) {
            // keep the current request
        }
    }

    private void stopLocationUpdates() {
        if (fused != null && fusedCallback != null) fused.removeLocationUpdates(fusedCallback);
        if (locationManager != null && gpsListener != null) locationManager.removeUpdates(gpsListener);
        fused = null;
        fusedCallback = null;
        locationManager = null;
        gpsListener = null;
        updatesRunning = false;
    }

    // ─── Lifecycle ────────────────────────────────────────────────────────────

    /** Stops GPS and the service. The recording file stays unless {@code clearSessionId} names it. */
    private void shutdown(String clearSessionId) {
        event("stop", null);
        stopLocationUpdates();
        stopBarometer();
        stopMonitors();
        synchronized (RecorderState.LOCK) {
            closeWriter();
            if (clearSessionId != null) RecordingFiles.delete(this, clearSessionId);
            RecorderState.mode = RecorderState.IDLE;
            RecorderState.sessionId = null;
            RecorderState.fixes.clear();
            RecorderState.baro.clear();
            RecorderState.hr.clear();
            RecorderState.preview.clear();
        }
        HeartRateMonitor.disconnect();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Swiped away from Recents: a warm-up stops, a recording carries on.
        boolean preview;
        synchronized (RecorderState.LOCK) { preview = RecorderState.PREVIEW.equals(RecorderState.mode); }
        if (preview) {
            shutdown(null);
        } else {
            event("task_removed", null);
            synchronized (RecorderState.LOCK) {
                for (BufferedWriter w : new BufferedWriter[] { writer, baroWriter }) {
                    if (w == null) continue;
                    try {
                        w.flush();
                    } catch (IOException ignored) {
                        // ignore
                    }
                }
            }
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        // Reached without shutdown() when the system stops the service (not on a process kill).
        event("service_destroyed", null);
        stopLocationUpdates();
        stopBarometer();
        stopMonitors();
        HeartRateMonitor.disconnect();
        synchronized (RecorderState.LOCK) {
            closeWriter();
            RecorderState.mode = RecorderState.IDLE;
            RecorderState.sessionId = null;
            RecorderState.fixes.clear();
            RecorderState.baro.clear();
            RecorderState.hr.clear();
            RecorderState.preview.clear();
        }
        super.onDestroy();
    }
}
