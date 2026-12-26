package com.trakio.app.run;

import android.Manifest;
import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.util.List;

/**
 * JS bridge for {@link RunRecorderService} (TS wrapper: src/lib/native/runRecorder.ts).
 * The JS recorder polls {@link #readSamples} about once a second while visible
 * and catches up after the app returns from the background.
 */
@CapacitorPlugin(
    name = "TrakioRunRecorder",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }),
        @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT })
    }
)
public class RunRecorderPlugin extends Plugin {

    private boolean granted(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    private String locationState() {
        if (granted(Manifest.permission.ACCESS_FINE_LOCATION) || granted(Manifest.permission.ACCESS_COARSE_LOCATION)) return "granted";
        PermissionState state = getPermissionState("location");
        return state == null ? "prompt" : state.toString();
    }

    private String notificationState() {
        if (Build.VERSION.SDK_INT < 33) return "granted";
        if (granted(Manifest.permission.POST_NOTIFICATIONS)) return "granted";
        PermissionState state = getPermissionState("notifications");
        return state == null ? "prompt" : state.toString();
    }

    /** Battery setting "Restricted" (API 28+): the system may stop even a foreground service. */
    static boolean backgroundRestricted(Context ctx) {
        if (Build.VERSION.SDK_INT < 28) return false;
        ActivityManager am = ctx.getSystemService(ActivityManager.class);
        return am != null && am.isBackgroundRestricted();
    }

    private JSObject status() {
        Context ctx = getContext();
        JSObject s = new JSObject();
        s.put("backgroundRestricted", backgroundRestricted(ctx));
        PowerManager power = ctx.getSystemService(PowerManager.class);
        s.put("powerSaveMode", power != null && power.isPowerSaveMode());
        s.put("manufacturer", Build.MANUFACTURER);
        s.put("model", Build.MODEL);
        s.put("sdkInt", Build.VERSION.SDK_INT);
        s.put("fieldTestMode", Diagnostics.fieldTestMode(ctx));
        android.location.LocationManager lm = ctx.getSystemService(android.location.LocationManager.class);
        s.put("locationEnabled", lm == null || androidx.core.location.LocationManagerCompat.isLocationEnabled(lm));
        s.put("location", locationState());
        s.put("precise", granted(Manifest.permission.ACCESS_FINE_LOCATION));
        s.put("notifications", notificationState());
        PowerManager pm = ctx.getSystemService(PowerManager.class);
        s.put("ignoringBatteryOptimizations", pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName()));
        boolean playServices;
        try {
            playServices = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(ctx) == ConnectionResult.SUCCESS;
        } catch (RuntimeException e) {
            playServices = false;
        }
        s.put("playServices", playServices);
        synchronized (RecorderState.LOCK) {
            s.put("mode", RecorderState.mode);
            s.put("provider", RecorderState.provider);
            if (RecorderState.lastError != null) s.put("lastError", RecorderState.lastError);
            if (RecorderState.RECORDING.equals(RecorderState.mode) && RecorderState.sessionId != null) {
                s.put("sessionId", RecorderState.sessionId);
                s.put("startedAtWall", RecorderState.startedAtWall);
            }
        }
        if (!s.has("sessionId")) {
            RecordingFiles.Meta meta = RecordingFiles.readMeta(ctx);
            if (meta != null) {
                JSObject recoverable = new JSObject();
                recoverable.put("sessionId", meta.sessionId);
                recoverable.put("startedAtWall", meta.startedAtWall);
                s.put("recoverable", recoverable);
            }
        }
        return s;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(status());
    }

    @PluginMethod
    public void requestLocation(PluginCall call) {
        if (granted(Manifest.permission.ACCESS_FINE_LOCATION)) {
            call.resolve(status());
            return;
        }
        requestPermissionForAlias("location", call, "onPermissionResult");
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || granted(Manifest.permission.POST_NOTIFICATIONS)) {
            call.resolve(status());
            return;
        }
        requestPermissionForAlias("notifications", call, "onPermissionResult");
    }

    @PermissionCallback
    private void onPermissionResult(PluginCall call) {
        call.resolve(status());
    }

    private Intent serviceIntent(String action) {
        return new Intent(getContext(), RunRecorderService.class).setAction(action);
    }

    @PluginMethod
    public void startPreview(PluginCall call) {
        if (!"granted".equals(locationState())) {
            call.reject("Location permission is required.", "PERMISSION");
            return;
        }
        synchronized (RecorderState.LOCK) {
            if (!RecorderState.IDLE.equals(RecorderState.mode)) {
                call.resolve();
                return;
            }
        }
        try {
            getContext().startForegroundService(serviceIntent(RunRecorderService.ACTION_PREVIEW));
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("Could not start GPS.", "START_FAILED", e);
        }
    }

    @PluginMethod
    public void stopPreview(PluginCall call) {
        boolean preview;
        synchronized (RecorderState.LOCK) { preview = RecorderState.PREVIEW.equals(RecorderState.mode); }
        if (preview) sendStop(null);
        call.resolve();
    }

    @PluginMethod
    public void startRecording(PluginCall call) {
        String sessionId = call.getString("sessionId");
        Double startedAtWall = call.getDouble("startedAtWall");
        if (!RecordingFiles.isSafeId(sessionId) || startedAtWall == null) {
            call.reject("A session id and start time are required.", "INVALID");
            return;
        }
        if (!"granted".equals(locationState())) {
            call.reject("Location permission is required.", "PERMISSION");
            return;
        }
        synchronized (RecorderState.LOCK) {
            if (RecorderState.RECORDING.equals(RecorderState.mode)) {
                if (sessionId.equals(RecorderState.sessionId)) {
                    JSObject ret = new JSObject();
                    ret.put("provider", RecorderState.provider);
                    call.resolve(ret);
                    return;
                }
                call.reject("Another recording is already active.", "BUSY");
                return;
            }
            if (RecorderState.pendingStartSessionId != null) {
                call.reject("Another recording is already starting.", "BUSY");
                return;
            }
            RecorderState.pendingStartSessionId = sessionId;
            RecorderState.pendingStartOk = null;
            RecorderState.pendingStartError = null;
            RecorderState.pendingStartProvider = null;
        }
        Intent intent = serviceIntent(RunRecorderService.ACTION_RECORD)
                .putExtra(RunRecorderService.EXTRA_SESSION_ID, sessionId)
                .putExtra(RunRecorderService.EXTRA_STARTED_AT_WALL, startedAtWall.longValue());
        try {
            getContext().startForegroundService(intent);
        } catch (RuntimeException e) {
            synchronized (RecorderState.LOCK) {
                if (sessionId.equals(RecorderState.pendingStartSessionId)) {
                    RecorderState.pendingStartSessionId = null;
                    RecorderState.pendingStartOk = null;
                }
            }
            call.reject("Could not start recording.", "START_FAILED", e);
            return;
        }
        // The service reports whether it actually entered recording mode (it can
        // still be refused by the foreground-service / GPS registration checks).
        final android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
        final long deadline = SystemClock.uptimeMillis() + 5000L;
        final Runnable[] waiter = new Runnable[1];
        waiter[0] = () -> {
            Boolean ok;
            String error;
            String provider;
            boolean timedOut = false;
            boolean mismatch = false;
            synchronized (RecorderState.LOCK) {
                boolean matches = sessionId.equals(RecorderState.pendingStartSessionId);
                if (!matches) {
                    mismatch = true;
                    ok = null;
                    error = null;
                    provider = null;
                } else if (RecorderState.pendingStartOk == null && SystemClock.uptimeMillis() >= deadline) {
                    timedOut = true;
                    RecorderState.pendingStartSessionId = null;
                    RecorderState.pendingStartOk = null;
                    RecorderState.pendingStartError = null;
                    RecorderState.pendingStartProvider = null;
                    ok = null;
                    error = null;
                    provider = null;
                } else if (RecorderState.pendingStartOk == null) {
                    handler.postDelayed(waiter[0], 50L);
                    return;
                } else {
                    ok = RecorderState.pendingStartOk;
                    error = RecorderState.pendingStartError;
                    provider = RecorderState.pendingStartProvider;
                    RecorderState.pendingStartSessionId = null;
                    RecorderState.pendingStartOk = null;
                    RecorderState.pendingStartError = null;
                    RecorderState.pendingStartProvider = null;
                }
            }
            if (mismatch) {
                call.reject("Could not start recording.", "START_FAILED");
                return;
            }
            if (timedOut) {
                // The service may still start the session after this promise gives
                // up; stop it so it can't keep recording without the JS recorder.
                // Keep the session files: a resumed session's saved data must not
                // be deleted, and the JS side clears a brand-new failed session.
                sendStop(null);
                call.reject("Could not start recording.", "START_FAILED");
                return;
            }
            if (Boolean.TRUE.equals(ok)) {
                JSObject ret = new JSObject();
                if (provider != null) ret.put("provider", provider);
                call.resolve(ret);
            } else {
                call.reject(error != null ? error : "Could not start recording.", "START_FAILED");
            }
        };
        handler.post(waiter[0]);
    }

    /**
     * Recording mode: fixes with tMs greater than {@code afterTMs}, plus the session's
     * current time {@code nowMs}. Preview mode: warm-up fixes with seq greater than
     * {@code afterSeq}. With {@code sessionId} for a session that is not running,
     * every fix saved in its file (recovery).
     */
    @PluginMethod
    public void readSamples(PluginCall call) {
        Double afterTMsArg = call.getDouble("afterTMs");
        Double afterSeqArg = call.getDouble("afterSeq");
        Double afterBaroArg = call.getDouble("afterBaroTMs");
        Double afterHrArg = call.getDouble("afterHrTMs");
        double afterHr = afterHrArg != null ? afterHrArg : -1;
        JSArray hr = new JSArray();
        String sessionId = call.getString("sessionId");
        double afterTMs = afterTMsArg != null ? afterTMsArg : -1;
        double afterSeq = afterSeqArg != null ? afterSeqArg : -1;
        double afterBaro = afterBaroArg != null ? afterBaroArg : -1;
        JSObject ret = new JSObject();
        JSArray out = new JSArray();
        JSArray baro = new JSArray();
        boolean fromFile = false;
        synchronized (RecorderState.LOCK) {
            String mode = RecorderState.mode;
            ret.put("mode", mode);
            ret.put("provider", RecorderState.provider);
            ret.put("locationEnabled", RecorderState.locationEnabled);
            boolean sameSession = sessionId == null || sessionId.equals(RecorderState.sessionId);
            if (RecorderState.RECORDING.equals(mode) && sameSession) {
                ret.put("sessionId", RecorderState.sessionId);
                ret.put("nowMs", Math.round((SystemClock.elapsedRealtimeNanos() - RecorderState.startElapsedNs) / 1_000_000.0));
                List<Fix> list = RecorderState.fixes;
                int start = list.size();
                while (start > 0 && list.get(start - 1).tMs > afterTMs) start--;
                for (int i = start; i < list.size(); i++) out.put(list.get(i).toJson());
                List<double[]> samples = RecorderState.baro;
                int b = samples.size();
                while (b > 0 && samples.get(b - 1)[0] > afterBaro) b--;
                for (int i = b; i < samples.size(); i++) baro.put(baroJson(samples.get(i)));
                for (long[] h : RecorderState.hr) {
                    if (h[0] <= afterHr) continue;
                    JSObject o = new JSObject();
                    o.put("tMs", h[0]);
                    o.put("bpm", h[1]);
                    hr.put(o);
                }
            } else if (sessionId != null) {
                fromFile = true;
            } else if (RecorderState.PREVIEW.equals(mode)) {
                for (Fix f : RecorderState.preview) if (f.seq > afterSeq) out.put(f.toJson());
            }
        }
        if (fromFile) {
            ret.put("sessionId", sessionId);
            for (Fix f : RecordingFiles.readFixes(getContext(), sessionId)) if (f.tMs > afterTMs) out.put(f.toJson());
            for (double[] b : RecordingFiles.readBaro(getContext(), sessionId)) if (b[0] > afterBaro) baro.put(baroJson(b));
            for (long[] h : RecordingFiles.readHr(getContext(), sessionId)) {
                if (h[0] <= afterHr) continue;
                JSObject o = new JSObject();
                o.put("tMs", h[0]);
                o.put("bpm", h[1]);
                hr.put(o);
            }
        }
        ret.put("fixes", out);
        ret.put("baro", baro);
        ret.put("hr", hr);
        call.resolve(ret);
    }

    private static JSObject baroJson(double[] sample) {
        JSObject o = new JSObject();
        o.put("tMs", (long) sample[0]);
        o.put("hPa", sample[1]);
        return o;
    }

    // ─── Field-test mode (M6, docs/m6-field-testing.md) ──────────────────────

    // Heart-rate strap (M13)

    private boolean bluetoothGranted() {
        if (Build.VERSION.SDK_INT < 31) return granted(Manifest.permission.ACCESS_FINE_LOCATION);
        return granted(Manifest.permission.BLUETOOTH_SCAN) && granted(Manifest.permission.BLUETOOTH_CONNECT);
    }

    @PluginMethod
    public void scanHeartRate(PluginCall call) {
        if (!bluetoothGranted()) {
            if (Build.VERSION.SDK_INT >= 31) {
                requestPermissionForAlias("bluetooth", call, "onBluetoothPermission");
            } else {
                call.reject("Location permission is needed to find Bluetooth devices.", "PERMISSION");
            }
            return;
        }
        doScan(call);
    }

    @PermissionCallback
    private void onBluetoothPermission(PluginCall call) {
        if (bluetoothGranted()) doScan(call);
        else call.reject("Allow Nearby devices for Trakio to use a heart-rate strap.", "PERMISSION");
    }

    private void doScan(PluginCall call) {
        Double timeout = call.getDouble("timeoutMs");
        HeartRateMonitor.scan(getContext(), timeout != null ? timeout.longValue() : 8000L, devices -> {
            JSArray out = new JSArray();
            for (String[] d : devices) {
                JSObject o = new JSObject();
                o.put("id", d[0]);
                o.put("name", d[1]);
                out.put(o);
            }
            JSObject ret = new JSObject();
            ret.put("devices", out);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void connectHeartRate(PluginCall call) {
        String id = call.getString("id");
        if (id == null || !bluetoothGranted()) {
            call.reject("Find a strap first.", "INVALID");
            return;
        }
        HeartRateMonitor.connect(getContext(), id, (name, error) -> {
            if (error != null) {
                call.reject(error, "CONNECT_FAILED");
            } else {
                JSObject ret = new JSObject();
                ret.put("name", name);
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void disconnectHeartRate(PluginCall call) {
        HeartRateMonitor.disconnect();
        call.resolve();
    }

    @PluginMethod
    public void getDiagnostics(PluginCall call) {
        Context ctx = getContext();
        JSObject ret = new JSObject();
        ret.put("fieldTestMode", Diagnostics.fieldTestMode(ctx));
        ret.put("batchScreenOff", Diagnostics.batchSetting(ctx));
        JSArray sessions = new JSArray();
        for (Diagnostics.Session d : Diagnostics.list(ctx)) {
            JSObject o = new JSObject();
            o.put("sessionId", d.sessionId);
            o.put("startedAtWall", d.startedAtWall);
            o.put("bytes", d.bytes);
            sessions.put(o);
        }
        ret.put("sessions", sessions);
        try {
            JSONObject device = Diagnostics.deviceInfo();
            ret.put("device", JSObject.fromJSONObject(device));
        } catch (JSONException ignored) {
            // optional
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void setDiagnostics(PluginCall call) {
        Boolean fieldTest = call.getBoolean("fieldTestMode");
        Boolean batch = call.getBoolean("batchScreenOff");
        Diagnostics.set(getContext(), fieldTest, batch);
        if (Boolean.FALSE.equals(fieldTest) && Boolean.TRUE.equals(call.getBoolean("deleteKept"))) Diagnostics.clearAll(getContext());
        getDiagnostics(call);
    }

    /** Writes the kept session as one spike-format JSONL in the app cache; returns its file:// URI for sharing. */
    @PluginMethod
    public void exportDiagnostics(PluginCall call) {
        String sessionId = call.getString("sessionId");
        if (!RecordingFiles.isSafeId(sessionId)) {
            call.reject("A session id is required.", "INVALID");
            return;
        }
        try {
            JSONObject header = Diagnostics.deviceInfo();
            header.put("type", "header");
            header.put("platform", "android");
            header.put("sessionId", sessionId);
            header.put("app", "trakio");
            header.put("format", "spike-trace-v1");
            // Session facts captured at Start (permissions, power state, provider), when known.
            for (Diagnostics.Session d : Diagnostics.list(getContext())) {
                if (d.sessionId.equals(sessionId)) header.put("startedAtWall", d.startedAtWall);
            }
            File out = Diagnostics.export(getContext(), sessionId, header);
            if (out == null) {
                call.reject("No diagnostics kept for that run.", "NOT_FOUND");
                return;
            }
            JSObject ret = new JSObject();
            ret.put("uri", android.net.Uri.fromFile(out).toString());
            ret.put("fileName", out.getName());
            ret.put("bytes", out.length());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not export diagnostics.", "EXPORT_FAILED", e);
        }
    }

    /** Stops GPS and the service; the recording file is kept until {@link #clearSession}. */
    @PluginMethod
    public void stopRecording(PluginCall call) {
        boolean running;
        synchronized (RecorderState.LOCK) { running = !RecorderState.IDLE.equals(RecorderState.mode); }
        if (running) sendStop(null);
        call.resolve();
    }

    /** Stops the session if it is running and deletes its files (saved or discarded). */
    @PluginMethod
    public void clearSession(PluginCall call) {
        String sessionId = call.getString("sessionId");
        if (!RecordingFiles.isSafeId(sessionId)) {
            call.reject("A session id is required.", "INVALID");
            return;
        }
        boolean running;
        synchronized (RecorderState.LOCK) {
            running = !RecorderState.IDLE.equals(RecorderState.mode)
                    && (RecorderState.PREVIEW.equals(RecorderState.mode) || sessionId.equals(RecorderState.sessionId));
        }
        if (running) sendStop(sessionId);
        else RecordingFiles.delete(getContext(), sessionId);
        call.resolve();
    }

    private void sendStop(String clearSessionId) {
        Intent intent = serviceIntent(RunRecorderService.ACTION_STOP);
        if (clearSessionId != null) intent.putExtra(RunRecorderService.EXTRA_CLEAR_SESSION, clearSessionId);
        try {
            getContext().startService(intent);
        } catch (RuntimeException ignored) {
            // The service is not running.
            if (clearSessionId != null) RecordingFiles.delete(getContext(), clearSessionId);
        }
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
        } catch (RuntimeException e) {
            getContext().startActivity(new Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
        call.resolve();
    }
}
