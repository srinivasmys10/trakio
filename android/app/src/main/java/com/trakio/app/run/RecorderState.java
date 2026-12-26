package com.trakio.app.run;

import java.io.BufferedWriter;
import java.util.ArrayDeque;
import java.util.ArrayList;

/**
 * Process-wide recorder state shared by {@link RunRecorderService} (writer) and
 * {@link RunRecorderPlugin} (reader). Guard every access with {@link #LOCK}.
 */
final class RecorderState {
    private RecorderState() {}

    static final Object LOCK = new Object();

    static final String IDLE = "idle";
    static final String PREVIEW = "preview";
    static final String RECORDING = "recording";

    static String mode = IDLE;
    static String sessionId = null;
    static long startedAtWall = 0;
    /** elapsedRealtimeNanos at the session's start; fix tMs is measured from it. */
    static long startElapsedNs = 0;
    static String provider = "fused";
    static String lastError = null;

    /** Every fix of the recording in tMs order (a 3 h run is about 11 000 small objects). */
    static final ArrayList<Fix> fixes = new ArrayList<>();
    /** Barometer samples of the recording as {tMs, hPa}, in time order (M6). */
    static final ArrayList<double[]> baro = new ArrayList<>();
    /** Strap heart rate of the recording as {tMs, bpm} (M13); also appended to <id>.hr.jsonl. */
    static final ArrayList<long[]> hr = new ArrayList<>();
    static BufferedWriter hrWriter = null;
    /** Location (the system switch) is on; false means no fixes will arrive (M6). */
    static boolean locationEnabled = true;
    /** Session info captured at Start, for the diagnostics export header. */
    static String sessionInfo = null;
    /** Warm-up fixes, newest last, capped. */
    static final ArrayDeque<Fix> preview = new ArrayDeque<>();
    static long previewSeq = 0;
    /** Start request handshake between the plugin promise and the service. */
    static String pendingStartSessionId = null;
    static Boolean pendingStartOk = null;
    static String pendingStartError = null;
    static String pendingStartProvider = null;
}
