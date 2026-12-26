package com.trakio.app.run;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/**
 * Milestone M6 field-test mode. Off by default. While on, a recording's raw
 * files (fixes, barometer, events) are kept in {@code filesDir/diagnostics/<id>/}
 * after the run is saved or discarded (newest {@link #KEEP} sessions), and can
 * be exported as one JSONL in the spike trace format (spikes/README.md) for
 * {@code spikes/analyze/analyze-trace.mjs}, {@code npm run tune} and the field
 * fixtures. filesDir is excluded from backup (data_extraction_rules.xml).
 */
final class Diagnostics {
    private Diagnostics() {}

    static final int KEEP = 20;
    private static final String PREFS = "trakio_diagnostics";
    private static final String KEY_FIELD_TEST = "fieldTestMode";
    private static final String KEY_BATCH = "batchScreenOff";

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean fieldTestMode(Context context) {
        return prefs(context).getBoolean(KEY_FIELD_TEST, false);
    }

    /** Experiment (PLAN M6 T10): let fused batch fixes up to 5 s while the screen is off. Field-test mode only. */
    static boolean batchScreenOff(Context context) {
        return fieldTestMode(context) && prefs(context).getBoolean(KEY_BATCH, false);
    }

    static void set(Context context, Boolean fieldTest, Boolean batch) {
        SharedPreferences.Editor e = prefs(context).edit();
        if (fieldTest != null) e.putBoolean(KEY_FIELD_TEST, fieldTest);
        if (batch != null) e.putBoolean(KEY_BATCH, batch);
        e.apply();
    }

    static boolean batchSetting(Context context) {
        return prefs(context).getBoolean(KEY_BATCH, false);
    }

    private static File root(Context context) {
        File d = new File(context.getFilesDir(), "diagnostics");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    /**
     * Moves a session's recording files into diagnostics (before they are deleted).
     * Returns false when the files could not be moved safely; callers must then
     * leave the originals in place instead of deleting them.
     */
    static boolean keep(Context context, String sessionId) {
        if (!RecordingFiles.isSafeId(sessionId)) return false;
        File[] sources = {
            RecordingFiles.samplesFile(context, sessionId),
            RecordingFiles.baroFile(context, sessionId),
            RecordingFiles.eventsFile(context, sessionId),
            RecordingFiles.hrFile(context, sessionId),
        };
        boolean any = false;
        for (File f : sources) if (f.exists()) { any = true; break; }
        if (!any) return true;
        File dir = new File(root(context), sessionId);
        boolean created = !dir.exists();
        if (created && !dir.mkdirs()) return false;
        File infoFile = new File(dir, "info.json");
        RecordingFiles.Meta meta = RecordingFiles.readMeta(context);
        try {
            JSONObject info = new JSONObject();
            info.put("sessionId", sessionId);
            if (meta != null && meta.sessionId.equals(sessionId)) info.put("startedAtWall", meta.startedAtWall);
            info.put("keptAtWall", System.currentTimeMillis());
            write(infoFile, info.toString());
        } catch (JSONException | IOException e) {
            infoFile.delete();
            if (created) dir.delete();
            return false;
        }
        File[] dests = {
            new File(dir, "fixes.jsonl"),
            new File(dir, "baro.jsonl"),
            new File(dir, "events.jsonl"),
            new File(dir, "hr.jsonl"),
        };
        boolean[] moved = new boolean[sources.length];
        for (int i = 0; i < sources.length; i++) {
            if (!sources[i].exists()) continue;
            if (moveFile(sources[i], dests[i])) {
                moved[i] = true;
                continue;
            }
            // Roll back earlier moves so the session's originals stay together.
            boolean restored = true;
            for (int j = i - 1; j >= 0; j--) {
                if (!moved[j]) continue;
                if (!moveFile(dests[j], sources[j])) restored = false;
            }
            if (restored) {
                infoFile.delete();
                String[] remains = dir.list();
                if (remains != null && remains.length == 0) dir.delete();
            }
            return false;
        }
        prune(context);
        return true;
    }

    private static boolean moveFile(File src, File dst) {
        try {
            java.nio.file.Files.move(src.toPath(), dst.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
            return true;
        } catch (IOException | RuntimeException ignored) {
            // Fall through to copy + delete (cross-filesystem or odd provider).
        }
        try (java.io.FileInputStream in = new java.io.FileInputStream(src);
             java.io.FileOutputStream out = new java.io.FileOutputStream(dst)) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.getFD().sync();
        } catch (IOException e) {
            dst.delete();
            return false;
        }
        if (src.delete()) return true;
        // Could not remove the source: avoid leaving a misleading duplicate.
        dst.delete();
        return false;
    }

    private static void prune(Context context) {
        List<Session> sessions = list(context);
        if (sessions.size() <= KEEP) return;
        File root = root(context);
        for (int i = KEEP; i < sessions.size(); i++) {
            deleteDir(new File(root, sessions.get(i).sessionId));
        }
    }

    private static void deleteDir(File dir) {
        File[] files = dir.listFiles();
        if (files != null) for (File f : files) f.delete();
        dir.delete();
    }

    static void clearAll(Context context) {
        File[] dirs = root(context).listFiles(File::isDirectory);
        if (dirs != null) for (File d : dirs) deleteDir(d);
    }

    static final class Session {
        final String sessionId;
        final long startedAtWall;
        final long bytes;

        Session(String sessionId, long startedAtWall, long bytes) {
            this.sessionId = sessionId;
            this.startedAtWall = startedAtWall;
            this.bytes = bytes;
        }
    }

    /** Kept sessions, newest first. */
    static List<Session> list(Context context) {
        List<Session> out = new ArrayList<>();
        File[] dirs = root(context).listFiles(File::isDirectory);
        if (dirs == null) return out;
        for (File d : dirs) {
            if (!RecordingFiles.isSafeId(d.getName())) continue;
            long started = d.lastModified();
            try {
                JSONObject info = new JSONObject(read(new File(d, "info.json")));
                started = info.optLong("startedAtWall", started);
            } catch (JSONException | IOException ignored) {
                // fall back to the folder time
            }
            long bytes = 0;
            File[] files = d.listFiles();
            if (files != null) for (File f : files) bytes += f.length();
            out.add(new Session(d.getName(), started, bytes));
        }
        Collections.sort(out, (a, b) -> Long.compare(b.startedAtWall, a.startedAtWall));
        return out;
    }

    /**
     * Writes {@code cache/exports/trakio-diagnostics-<date>-<id8>.jsonl} in the
     * spike trace format and returns it, or null when the session isn't kept.
     */
    static File export(Context context, String sessionId, JSONObject header) throws IOException, JSONException {
        if (!RecordingFiles.isSafeId(sessionId)) return null;
        File dir = new File(root(context), sessionId);
        File fixesFile = new File(dir, "fixes.jsonl");
        File eventsFile = new File(dir, "events.jsonl");
        File baroFile = new File(dir, "baro.jsonl");
        File hrFile = new File(dir, "hr.jsonl");
        if (!fixesFile.exists() && !eventsFile.exists() && !baroFile.exists() && !hrFile.exists()) return null;
        // Facts recorded at Start (permissions, power state) and the provider actually used.
        if (eventsFile.exists()) {
            for (String raw : readLines(eventsFile)) {
                try {
                    JSONObject e = new JSONObject(raw);
                    String name = e.optString("name");
                    if ("session_start".equals(name)) {
                        java.util.Iterator<String> keys = e.keys();
                        while (keys.hasNext()) {
                            String k = keys.next();
                            if (k.equals("type") || k.equals("t_ms") || k.equals("name")) continue;
                            if (k.equals("sessionId") || k.equals("platform") || k.equals("app") || k.equals("format")) continue;
                            header.put(k, e.get(k));
                        }
                    } else if ("provider".equals(name) && e.has("provider")) {
                        header.put("mode", e.getString("provider"));
                    }
                } catch (JSONException ignored) {
                    // torn line
                }
            }
        }
        header.put("type", "header");
        String provider = header.optString("mode", "fused");

        List<Line> lines = new ArrayList<>();
        if (fixesFile.exists()) {
            for (String raw : readLines(fixesFile)) {
                Fix f = Fix.fromJson(raw);
                if (f == null) continue;
                JSONObject o = new JSONObject();
                o.put("type", "fix");
                o.put("t_ms", f.tMs);
                o.put("wall", f.wallMs);
                o.put("lat", f.lat);
                o.put("lon", f.lon);
                putIf(o, "acc", f.accM);
                putIf(o, "speed", f.speedMps);
                putIf(o, "bearing", f.bearingDeg);
                putIf(o, "alt", f.altMslM);
                putIf(o, "altEllipsoid", f.altEllipsoidM);
                putIf(o, "vAcc", f.vAccM);
                if (f.mock) o.put("mock", true);
                o.put("provider", provider);
                lines.add(new Line(f.tMs, o.toString()));
            }
        }
        for (String name : new String[] { "baro.jsonl", "events.jsonl", "hr.jsonl" }) {
            File f = new File(dir, name);
            if (!f.exists()) continue;
            for (String raw : readLines(f)) {
                try {
                    JSONObject o = new JSONObject(raw);
                    lines.add(new Line(o.optDouble("t_ms", 0), raw));
                } catch (JSONException ignored) {
                    // torn line
                }
            }
        }
        // Stable sort keeps file order for equal times.
        Collections.sort(lines, (a, b) -> Double.compare(a.tMs, b.tMs));

        long started = header.optLong("startedAtWall", 0);
        String day;
        if (started > 0) {
            java.text.SimpleDateFormat format = new java.text.SimpleDateFormat("yyyy-MM-dd-HHmm", java.util.Locale.ROOT);
            format.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            day = format.format(new java.util.Date(started));
        } else {
            day = "session";
        }
        File outDir = new File(context.getCacheDir(), "exports");
        if (!outDir.exists()) outDir.mkdirs();
        File out = new File(outDir, "trakio-diagnostics-" + day + "-" + sessionId.substring(0, 8) + ".jsonl");
        try (BufferedWriter w = new BufferedWriter(new OutputStreamWriter(new FileOutputStream(out, false), StandardCharsets.UTF_8))) {
            w.write(header.toString());
            w.write('\n');
            for (Line l : lines) {
                w.write(l.text);
                w.write('\n');
            }
        }
        return out;
    }

    /** Device facts for the export header (and the plugin status). */
    static JSONObject deviceInfo() throws JSONException {
        JSONObject o = new JSONObject();
        o.put("manufacturer", Build.MANUFACTURER);
        o.put("brand", Build.BRAND);
        o.put("model", Build.MODEL);
        o.put("device", Build.MANUFACTURER + " " + Build.MODEL);
        o.put("androidRelease", Build.VERSION.RELEASE);
        o.put("sdkInt", Build.VERSION.SDK_INT);
        return o;
    }

    private static final class Line {
        final double tMs;
        final String text;

        Line(double tMs, String text) {
            this.tMs = tMs;
            this.text = text;
        }
    }

    private static void putIf(JSONObject o, String key, double value) throws JSONException {
        if (!Double.isNaN(value) && !Double.isInfinite(value)) o.put(key, value);
    }

    private static List<String> readLines(File f) throws IOException {
        List<String> out = new ArrayList<>();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) if (!line.trim().isEmpty()) out.add(line);
        }
        return out;
    }

    private static String read(File f) throws IOException {
        StringBuilder sb = new StringBuilder();
        for (String l : readLines(f)) sb.append(l);
        return sb.toString();
    }

    private static void write(File f, String text) throws IOException {
        try (OutputStreamWriter w = new OutputStreamWriter(new FileOutputStream(f, false), StandardCharsets.UTF_8)) {
            w.write(text);
        }
    }
}
