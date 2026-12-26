package com.trakio.app.run;

import android.location.Location;
import android.os.Build;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * One location sample. Missing values are NaN and left out of the JSON, never
 * written as zero. {@code tMs} is milliseconds from the start of the recording
 * on the monotonic elapsed-realtime clock (PLAN.md §3.3).
 */
final class Fix {
    long seq = -1;
    long tMs = -1;
    long wallMs;
    double lat;
    double lon;
    double accM = Double.NaN;
    double speedMps = Double.NaN;
    double bearingDeg = Double.NaN;
    double altMslM = Double.NaN;
    double altEllipsoidM = Double.NaN;
    double vAccM = Double.NaN;
    boolean mock;

    @SuppressWarnings("deprecation")
    static Fix from(Location l) {
        Fix f = new Fix();
        f.wallMs = l.getTime();
        f.lat = l.getLatitude();
        f.lon = l.getLongitude();
        if (l.hasAccuracy()) f.accM = l.getAccuracy();
        if (l.hasSpeed()) f.speedMps = l.getSpeed();
        if (l.hasBearing()) f.bearingDeg = l.getBearing();
        if (l.hasAltitude()) f.altEllipsoidM = l.getAltitude();
        if (Build.VERSION.SDK_INT >= 34 && l.hasMslAltitude()) f.altMslM = l.getMslAltitudeMeters();
        if (l.hasVerticalAccuracy()) f.vAccM = l.getVerticalAccuracyMeters();
        f.mock = Build.VERSION.SDK_INT >= 31 ? l.isMock() : l.isFromMockProvider();
        return f;
    }

    private static void putIf(JSONObject o, String key, double value) throws JSONException {
        if (!Double.isNaN(value) && !Double.isInfinite(value)) o.put(key, value);
    }

    JSONObject toJson() {
        JSONObject o = new JSONObject();
        try {
            if (seq >= 0) o.put("seq", seq);
            if (tMs >= 0) o.put("tMs", tMs);
            o.put("wallMs", wallMs);
            o.put("lat", lat);
            o.put("lon", lon);
            putIf(o, "accM", accM);
            putIf(o, "speedMps", speedMps);
            putIf(o, "bearingDeg", bearingDeg);
            putIf(o, "altMslM", altMslM);
            putIf(o, "altEllipsoidM", altEllipsoidM);
            putIf(o, "vAccM", vAccM);
            if (mock) o.put("mock", true);
        } catch (JSONException ignored) {
            // Only non-finite numbers throw, and those are filtered above.
        }
        return o;
    }

    /** Null for a torn or invalid line (a killed process can leave one at the end of the file). */
    static Fix fromJson(String line) {
        try {
            JSONObject o = new JSONObject(line);
            Fix f = new Fix();
            f.tMs = o.optLong("tMs", -1);
            f.wallMs = o.optLong("wallMs", 0);
            f.lat = o.getDouble("lat");
            f.lon = o.getDouble("lon");
            f.accM = o.optDouble("accM", Double.NaN);
            f.speedMps = o.optDouble("speedMps", Double.NaN);
            f.bearingDeg = o.optDouble("bearingDeg", Double.NaN);
            f.altMslM = o.optDouble("altMslM", Double.NaN);
            f.altEllipsoidM = o.optDouble("altEllipsoidM", Double.NaN);
            f.vAccM = o.optDouble("vAccM", Double.NaN);
            f.mock = o.optBoolean("mock", false);
            return f.tMs >= 0 ? f : null;
        } catch (JSONException e) {
            return null;
        }
    }
}
