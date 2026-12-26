package com.trakio.app.run;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.os.SystemClock;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Milestone M13: a Bluetooth LE heart-rate strap (standard Heart Rate service
 * 0x180D, measurement 0x2A37). Lives in the app process, which the location
 * foreground service keeps alive, so readings continue with the screen locked.
 * Readings are stamped on the recorder's session clock while recording
 * ({@link RecorderState#hr}) and read by the JS recorder with the fixes.
 */
final class HeartRateMonitor {
    private HeartRateMonitor() {}

    static final UUID HR_SERVICE = UUID.fromString("0000180d-0000-1000-8000-00805f9b34fb");
    static final UUID HR_MEASUREMENT = UUID.fromString("00002a37-0000-1000-8000-00805f9b34fb");
    static final UUID CCC = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");

    interface ScanDone { void done(List<String[]> devices); }
    interface ConnectDone { void done(String name, String error); }

    private static final Handler main = new Handler(Looper.getMainLooper());
    private static final long CONNECT_TIMEOUT_MS = 15_000L;
    private static BluetoothGatt gatt;
    private static String connectedName;
    /** Bumped on every connect/disconnect so callbacks from an old GATT can't touch the new one. */
    private static int generation = 0;

    static synchronized String connectedName() { return connectedName; }

    /** Heart-rate value from a measurement, or -1 when malformed (same rules as heartRateStrap.ts). */
    static int parse(byte[] value) {
        if (value == null || value.length < 2) return -1;
        boolean wide = (value[0] & 0x01) != 0;
        if (wide && value.length < 3) return -1;
        int bpm = wide ? ((value[1] & 0xff) | ((value[2] & 0xff) << 8)) : (value[1] & 0xff);
        return bpm > 0 && bpm < 255 ? bpm : -1;
    }

    private static BluetoothAdapter adapter(Context context) {
        BluetoothManager m = context.getSystemService(BluetoothManager.class);
        return m == null ? null : m.getAdapter();
    }

    @SuppressLint("MissingPermission")
    static void scan(Context context, long timeoutMs, ScanDone callback) {
        BluetoothAdapter a = adapter(context);
        BluetoothLeScanner scanner = a != null && a.isEnabled() ? a.getBluetoothLeScanner() : null;
        if (scanner == null) {
            callback.done(Collections.emptyList());
            return;
        }
        Map<String, String[]> found = new LinkedHashMap<>();
        ScanCallback cb = new ScanCallback() {
            @Override
            public void onScanResult(int type, ScanResult result) {
                BluetoothDevice d = result.getDevice();
                String name = d.getName() != null ? d.getName() : "Heart-rate strap";
                synchronized (found) { found.put(d.getAddress(), new String[] { d.getAddress(), name }); }
            }
        };
        List<ScanFilter> filters = Collections.singletonList(new ScanFilter.Builder().setServiceUuid(new ParcelUuid(HR_SERVICE)).build());
        ScanSettings settings = new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build();
        try {
            scanner.startScan(filters, settings, cb);
        } catch (SecurityException | IllegalStateException e) {
            callback.done(Collections.emptyList());
            return;
        }
        main.postDelayed(() -> {
            try { scanner.stopScan(cb); } catch (SecurityException | IllegalStateException ignored) { /* adapter off */ }
            synchronized (found) { callback.done(new ArrayList<>(found.values())); }
        }, Math.max(2000, Math.min(timeoutMs, 20000)));
    }

    @SuppressLint("MissingPermission")
    static synchronized void connect(Context context, String address, ConnectDone callback) {
        disconnect();
        BluetoothAdapter a = adapter(context);
        if (a == null || !BluetoothAdapter.checkBluetoothAddress(address)) {
            callback.done(null, "Bluetooth isn't available.");
            return;
        }
        BluetoothDevice device = a.getRemoteDevice(address);
        final int myGen = generation;
        final boolean[] reported = { false };
        final Object timeoutToken = new Object();
        final Runnable timeout = () -> {
            boolean fail = false;
            synchronized (HeartRateMonitor.class) {
                if (myGen == generation && !reported[0]) {
                    reported[0] = true;
                    fail = true;
                }
            }
            if (!fail) return;
            disconnect();
            callback.done(null, "Couldn't connect to the strap.");
        };
        main.postAtTime(timeout, timeoutToken, SystemClock.uptimeMillis() + CONNECT_TIMEOUT_MS);
        BluetoothGattCallback cb = new BluetoothGattCallback() {
            @Override
            public void onConnectionStateChange(BluetoothGatt g, int status, int newState) {
                boolean connected;
                boolean reportFailure = false;
                synchronized (HeartRateMonitor.class) {
                    if (myGen != generation) {
                        try { g.close(); } catch (RuntimeException ignored) { /* old connection */ }
                        return;
                    }
                    connected = newState == BluetoothProfile.STATE_CONNECTED;
                    if (!connected && newState == BluetoothProfile.STATE_DISCONNECTED) {
                        connectedName = null;
                        if (!reported[0]) {
                            reported[0] = true;
                            reportFailure = true;
                        }
                    }
                }
                if (connected) {
                    g.discoverServices();
                } else if (reportFailure) {
                    main.removeCallbacksAndMessages(timeoutToken);
                    main.post(() -> callback.done(null, "Couldn't connect to the strap."));
                    // Auto-connect (below) brings it back when it's in range again.
                }
            }

            @Override
            public void onServicesDiscovered(BluetoothGatt g, int status) {
                BluetoothGattService s = g.getService(HR_SERVICE);
                BluetoothGattCharacteristic c = s != null ? s.getCharacteristic(HR_MEASUREMENT) : null;
                synchronized (HeartRateMonitor.class) {
                    if (myGen != generation) return;
                }
                if (c == null) {
                    boolean report = false;
                    synchronized (HeartRateMonitor.class) {
                        if (myGen == generation && !reported[0]) { reported[0] = true; report = true; }
                    }
                    if (report) {
                        main.removeCallbacksAndMessages(timeoutToken);
                        main.post(() -> callback.done(null, "That device has no heart-rate service."));
                    }
                    return;
                }
                g.setCharacteristicNotification(c, true);
                BluetoothGattDescriptor d = c.getDescriptor(CCC);
                if (d != null) {
                    if (Build.VERSION.SDK_INT >= 33) {
                        g.writeDescriptor(d, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                    } else {
                        writeLegacy(g, d);
                    }
                }
                String name = device.getName() != null ? device.getName() : "Heart-rate strap";
                boolean report = false;
                synchronized (HeartRateMonitor.class) {
                    if (myGen != generation) return;
                    connectedName = name;
                    if (!reported[0]) { reported[0] = true; report = true; }
                }
                if (report) {
                    main.removeCallbacksAndMessages(timeoutToken);
                    main.post(() -> callback.done(name, null));
                }
            }

            @Override
            public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] value) {
                synchronized (HeartRateMonitor.class) {
                    if (myGen != generation) return;
                }
                onValue(value);
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
                if (Build.VERSION.SDK_INT < 33) {
                    synchronized (HeartRateMonitor.class) {
                        if (myGen != generation) return;
                    }
                    onValue(c.getValue());
                }
            }
        };
        try {
            gatt = device.connectGatt(context, true, cb, BluetoothDevice.TRANSPORT_LE);
            if (gatt == null) {
                main.removeCallbacksAndMessages(timeoutToken);
                callback.done(null, "Couldn't connect to the strap.");
            }
        } catch (SecurityException e) {
            main.removeCallbacksAndMessages(timeoutToken);
            callback.done(null, "Allow Nearby devices for Trakio to use a strap.");
        }
    }

    @SuppressWarnings("deprecation")
    @SuppressLint("MissingPermission")
    private static void writeLegacy(BluetoothGatt g, BluetoothGattDescriptor d) {
        d.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
        g.writeDescriptor(d);
    }

    private static void onValue(byte[] value) {
        int bpm = parse(value);
        if (bpm < 0) return;
        synchronized (RecorderState.LOCK) {
            if (!RecorderState.RECORDING.equals(RecorderState.mode)) return;
            long t = Math.round((SystemClock.elapsedRealtimeNanos() - RecorderState.startElapsedNs) / 1_000_000.0);
            List<long[]> list = RecorderState.hr;
            if (t < 0 || (!list.isEmpty() && t <= list.get(list.size() - 1)[0])) return;
            list.add(new long[] { t, bpm });
            if (RecorderState.hrWriter != null) {
                try {
                    org.json.JSONObject o = new org.json.JSONObject();
                    o.put("type", "hr");
                    o.put("t_ms", t);
                    o.put("bpm", bpm);
                    RecorderState.hrWriter.write(o.toString());
                    RecorderState.hrWriter.write('\n');
                    RecorderState.hrWriter.flush();
                } catch (java.io.IOException | org.json.JSONException ignored) {
                    // The in-memory copy still has it.
                }
            }
        }
    }

    @SuppressLint("MissingPermission")
    static synchronized void disconnect() {
        generation++;
        if (gatt != null) {
            try {
                gatt.disconnect();
                gatt.close();
            } catch (SecurityException ignored) {
                // permission revoked
            }
        }
        gatt = null;
        connectedName = null;
    }
}
