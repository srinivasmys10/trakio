package com.trakio.app.run;

import android.content.Context;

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
import java.util.List;

/**
 * App-private recording files: {@code filesDir/recordings/active.json} (the
 * current session) and {@code <sessionId>.jsonl} (append-only fixes). filesDir
 * is already excluded from backup and device transfer (data_extraction_rules.xml).
 */
final class RecordingFiles {
    private RecordingFiles() {}

    static final class Meta {
        final String sessionId;
        final long startedAtWall;

        Meta(String sessionId, long startedAtWall) {
            this.sessionId = sessionId;
            this.startedAtWall = startedAtWall;
        }
    }

    /** Session ids are client UUIDs; anything else is refused so it can't escape the directory. */
    static boolean isSafeId(String id) {
        return id != null && id.matches("[0-9a-fA-F-]{8,64}");
    }

    private static File dir(Context context) {
        File d = new File(context.getFilesDir(), "recordings");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    private static File metaFile(Context context) {
        return new File(dir(context), "active.json");
    }

    static File samplesFile(Context context, String sessionId) {
        return new File(dir(context), sessionId + ".jsonl");
    }

    /** Barometer samples, one {@code {"type":"baro","t_ms":…,"hPa":…}} per line (M6). */
    static File baroFile(Context context, String sessionId) {
        return new File(dir(context), sessionId + ".baro.jsonl");
    }

    /** Diagnostic events in the spike trace format, {@code {"type":"event","t_ms":…,"name":…}} (M6). */
    static File eventsFile(Context context, String sessionId) {
        return new File(dir(context), sessionId + ".events.jsonl");
    }

    /** Strap heart-rate samples, one {@code {"type":"hr","t_ms":…,"bpm":…}} per line (M13). */
    static File hrFile(Context context, String sessionId) {
        return new File(dir(context), sessionId + ".hr.jsonl");
    }

    static BufferedWriter openAppend(File file) throws IOException {
        return new BufferedWriter(new OutputStreamWriter(new FileOutputStream(file, true), StandardCharsets.UTF_8));
    }

    /** Heart-rate samples as {tMs, bpm} pairs in time order (torn lines skipped). */
    static List<long[]> readHr(Context context, String sessionId) {
        List<long[]> out = new ArrayList<>();
        if (!isSafeId(sessionId)) return out;
        File f = hrFile(context, sessionId);
        if (!f.exists()) return out;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            String line;
            long lastT = -1;
            while ((line = r.readLine()) != null) {
                try {
                    JSONObject o = new JSONObject(line);
                    long t = Math.round(o.getDouble("t_ms"));
                    long bpm = o.getLong("bpm");
                    if (t <= lastT || t < 0 || bpm <= 0 || bpm >= 255) continue;
                    lastT = t;
                    out.add(new long[] { t, bpm });
                } catch (JSONException ignored) {
                    // torn line
                }
            }
        } catch (IOException ignored) {
            // Return what was read.
        }
        return out;
    }

    /** Barometer samples as {tMs, hPa} pairs in time order (torn lines skipped). */
    static List<double[]> readBaro(Context context, String sessionId) {
        List<double[]> out = new ArrayList<>();
        if (!isSafeId(sessionId)) return out;
        File f = baroFile(context, sessionId);
        if (!f.exists()) return out;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            String line;
            double lastT = -1;
            while ((line = r.readLine()) != null) {
                try {
                    JSONObject o = new JSONObject(line);
                    double t = o.getDouble("t_ms");
                    double hPa = o.getDouble("hPa");
                    if (t <= lastT || hPa < 300 || hPa > 1100) continue;
                    lastT = t;
                    out.add(new double[] { t, hPa });
                } catch (JSONException ignored) {
                    // torn line
                }
            }
        } catch (IOException ignored) {
            // Return what was read.
        }
        return out;
    }

    static boolean writeMeta(Context context, Meta meta) {
        File target = metaFile(context);
        File tmp = new File(target.getPath() + ".tmp");
        try {
            JSONObject o = new JSONObject();
            o.put("sessionId", meta.sessionId);
            o.put("startedAtWall", meta.startedAtWall);
            try (FileOutputStream fos = new FileOutputStream(tmp, false);
                 OutputStreamWriter w = new OutputStreamWriter(fos, StandardCharsets.UTF_8)) {
                w.write(o.toString());
                w.flush();
                try {
                    fos.getFD().sync();
                } catch (IOException ignored) {
                    // Best effort.
                }
            }
            // Never delete the existing active marker before the replacement is
            // in place: losing active.json would hide a recoverable session.
            try {
                java.nio.file.Files.move(
                        tmp.toPath(),
                        target.toPath(),
                        java.nio.file.StandardCopyOption.REPLACE_EXISTING,
                        java.nio.file.StandardCopyOption.ATOMIC_MOVE);
                return true;
            } catch (IOException first) {
                try {
                    java.nio.file.Files.move(
                            tmp.toPath(),
                            target.toPath(),
                            java.nio.file.StandardCopyOption.REPLACE_EXISTING);
                    return true;
                } catch (IOException ignored) {
                    // Keep the existing marker and remove the temp file.
                }
            }
            tmp.delete();
            return false;
        } catch (IOException | JSONException ignored) {
            // Recovery then relies on the fixes file alone.
            tmp.delete();
            return false;
        }
    }

    /** Deletes active.json only when it points at {@code sessionId}. */
    static void clearMeta(Context context, String sessionId) {
        if (!isSafeId(sessionId)) return;
        Meta meta = readMeta(context);
        if (meta != null && meta.sessionId.equals(sessionId)) metaFile(context).delete();
    }

    static Meta readMeta(Context context) {
        File f = metaFile(context);
        if (!f.exists()) return null;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = r.readLine()) != null) sb.append(line);
            JSONObject o = new JSONObject(sb.toString());
            String id = o.getString("sessionId");
            if (!isSafeId(id)) return null;
            return new Meta(id, o.getLong("startedAtWall"));
        } catch (IOException | JSONException e) {
            return null;
        }
    }

    static BufferedWriter openAppend(Context context, String sessionId) throws IOException {
        return new BufferedWriter(new OutputStreamWriter(new FileOutputStream(samplesFile(context, sessionId), true), StandardCharsets.UTF_8));
    }

    /** Every complete fix for a session, in time order (torn lines skipped). */
    static List<Fix> readFixes(Context context, String sessionId) {
        List<Fix> out = new ArrayList<>();
        if (!isSafeId(sessionId)) return out;
        File f = samplesFile(context, sessionId);
        if (!f.exists()) return out;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            String line;
            long lastT = -1;
            while ((line = r.readLine()) != null) {
                Fix fix = Fix.fromJson(line);
                if (fix == null || fix.tMs <= lastT) continue;
                lastT = fix.tMs;
                out.add(fix);
            }
        } catch (IOException ignored) {
            // Return what was read.
        }
        return out;
    }

    /**
     * Deletes a session's files, and the active marker when it points at that
     * session. In field-test mode the files are moved to diagnostics first; if
     * keeping fails the originals are left intact rather than deleted.
     */
    static void delete(Context context, String sessionId) {
        if (!isSafeId(sessionId)) return;
        if (Diagnostics.fieldTestMode(context) && !Diagnostics.keep(context, sessionId)) return;
        samplesFile(context, sessionId).delete();
        baroFile(context, sessionId).delete();
        eventsFile(context, sessionId).delete();
        hrFile(context, sessionId).delete();
        Meta meta = readMeta(context);
        if (meta == null || meta.sessionId.equals(sessionId)) metaFile(context).delete();
    }
}
