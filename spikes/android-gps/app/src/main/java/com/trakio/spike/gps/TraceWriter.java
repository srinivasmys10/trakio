package com.trakio.spike.gps;

import android.content.Context;

import org.json.JSONObject;

import java.io.BufferedWriter;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Append-only JSONL trace in app-private storage (filesDir/traces). Flushes every few lines so a
 * process kill loses at most a handful of samples — enough for the spike to measure kills.
 */
final class TraceWriter {
    private static final int FLUSH_EVERY_LINES = 5;

    private final File file;
    private final BufferedWriter out;
    private int pending = 0;
    private boolean closed = false;

    private TraceWriter(File file) throws IOException {
        this.file = file;
        this.out = new BufferedWriter(new OutputStreamWriter(new FileOutputStream(file, true), StandardCharsets.UTF_8));
    }

    static TraceWriter create(Context context, String tag) throws IOException {
        File dir = new File(context.getFilesDir(), "traces");
        if (!dir.exists() && !dir.mkdirs()) throw new IOException("Could not create " + dir);
        String stamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date());
        return new TraceWriter(new File(dir, "trakio-" + tag + "-" + stamp + ".jsonl"));
    }

    synchronized void line(JSONObject json) {
        if (closed) return;
        try {
            out.write(json.toString());
            out.write('\n');
            if (++pending >= FLUSH_EVERY_LINES) flush();
        } catch (IOException ignored) {
            // Spike: a failed write shows up as missing seconds in the analysis.
        }
    }

    synchronized void flush() {
        if (closed) return;
        try {
            out.flush();
            pending = 0;
        } catch (IOException ignored) {
            // ignore
        }
    }

    synchronized void close() {
        if (closed) return;
        try {
            out.close();
        } catch (IOException ignored) {
            // ignore
        }
        closed = true;
    }

    String name() {
        return file.getName();
    }
}
