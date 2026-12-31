package com.trakio.app.health

import android.content.Intent
import android.net.Uri
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ElevationGainedRecord
import androidx.health.connect.client.records.ExerciseLap
import androidx.health.connect.client.records.ExerciseRoute
import androidx.health.connect.client.records.ExerciseRouteResult
import androidx.health.connect.client.records.ExerciseSegment
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SpeedRecord
import androidx.health.connect.client.records.StepsCadenceRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.metadata.DataOrigin
import androidx.health.connect.client.records.metadata.Device
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.health.connect.client.units.Length
import androidx.health.connect.client.units.Velocity
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneOffset
import kotlin.reflect.KClass

/**
 * Milestones M9/M10 (PLAN §3.8): Health Connect bridge. Deliberately thin —
 * it converts the JSON built and read by src/lib/health/healthConnectMapping.ts
 * to and from Health Connect records. Foreground use only (no background read).
 * Permissions are requested from the "Google Health" screen, never at start-up.
 */
@CapacitorPlugin(name = "TrakioHealthConnect")
class TrakioHealthConnectPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var pendingRequest: Set<String> = emptySet()

    private val permissionsByName: Map<String, String> = mapOf(
        "exercise_write" to HealthPermission.getWritePermission(ExerciseSessionRecord::class),
        "route_write" to HealthPermission.PERMISSION_WRITE_EXERCISE_ROUTE,
        "distance_write" to HealthPermission.getWritePermission(DistanceRecord::class),
        "speed_write" to HealthPermission.getWritePermission(SpeedRecord::class),
        "heart_rate_write" to HealthPermission.getWritePermission(HeartRateRecord::class),
        "elevation_write" to HealthPermission.getWritePermission(ElevationGainedRecord::class),
        "exercise_read" to HealthPermission.getReadPermission(ExerciseSessionRecord::class),
        "route_read" to "android.permission.health.READ_EXERCISE_ROUTES",
        "distance_read" to HealthPermission.getReadPermission(DistanceRecord::class),
        "speed_read" to HealthPermission.getReadPermission(SpeedRecord::class),
        "heart_rate_read" to HealthPermission.getReadPermission(HeartRateRecord::class),
        "elevation_read" to HealthPermission.getReadPermission(ElevationGainedRecord::class),
        "calories_read" to HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class),
        "cadence_read" to HealthPermission.getReadPermission(StepsCadenceRecord::class),
    )

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

    private fun availability(): String = when (HealthConnectClient.getSdkStatus(context, PROVIDER)) {
        HealthConnectClient.SDK_AVAILABLE -> "available"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update_required"
        else -> "unavailable"
    }

    private fun client(): HealthConnectClient? =
        if (availability() == "available") HealthConnectClient.getOrCreate(context) else null

    private suspend fun granted(): Set<String> {
        val c = client() ?: return emptySet()
        val raw = c.permissionController.getGrantedPermissions()
        return permissionsByName.filterValues { it in raw }.keys
    }

    private suspend fun statusObject(): JSObject {
        val o = JSObject()
        o.put("availability", availability())
        o.put("granted", JSArray(granted().toList()))
        return o
    }

    /** Runs a suspend block for a call; any exception rejects the call instead of crashing. */
    private fun launch(call: PluginCall, block: suspend () -> Unit) {
        scope.launch {
            try {
                block()
            } catch (e: SecurityException) {
                call.reject("Health Connect permission is missing.", "PERMISSION", e)
            } catch (e: Exception) {
                call.reject(e.message ?: "Health Connect failed.", "FAILED", e)
            }
        }
    }

    @PluginMethod
    fun getStatus(call: PluginCall) = launch(call) { call.resolve(statusObject()) }

    @PluginMethod
    fun requestAccess(call: PluginCall) {
        if (availability() != "available") {
            launch(call) { call.resolve(statusObject()) }
            return
        }
        val wanted = mutableSetOf<String>()
        if (call.getBoolean("write", false) == true) wanted += permissionsByName.filterKeys { it.endsWith("_write") }.values
        if (call.getBoolean("read", false) == true) wanted += permissionsByName.filterKeys { it.endsWith("_read") }.values
        pendingRequest = wanted
        val intent = PermissionController.createRequestPermissionResultContract().createIntent(context, wanted)
        startActivityForResult(call, intent, "onAccessResult")
    }

    @ActivityCallback
    fun onAccessResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        // The result only lists what was granted now; status() re-reads everything.
        PermissionController.createRequestPermissionResultContract().parseResult(result.resultCode, result.data)
        launch(call) { call.resolve(statusObject()) }
    }

    @PluginMethod
    fun openHealthConnect(call: PluginCall) {
        val intent = if (availability() == "update_required") {
            Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$PROVIDER&url=healthconnect%3A%2F%2Fonboarding"))
                .setPackage("com.android.vending")
        } else {
            Intent("androidx.health.ACTION_HEALTH_CONNECT_SETTINGS")
        }
        try {
            activity.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            call.resolve()
        } catch (e: Exception) {
            call.reject("Couldn't open Health Connect.", "UNAVAILABLE", e)
        }
    }

    // ─── Write (M9) ──────────────────────────────────────────────────────────

    private fun inst(ms: Long): Instant = Instant.ofEpochMilli(ms)

    private fun JSONObject.ms(key: String): Long = getDouble(key).toLong()

    private fun JSONArray.objects(): List<JSONObject> = (0 until length()).map { getJSONObject(it) }

    @PluginMethod
    fun writeRun(call: PluginCall) = launch(call) {
        val c = client() ?: throw IllegalStateException("Health Connect isn't available.")
        val p = call.getObject("payload") ?: throw IllegalArgumentException("payload is required")
        val have = granted()
        val version = p.getDouble("version").toLong()
        val zone = ZoneOffset.ofTotalSeconds(p.getInt("zoneOffsetMin") * 60)
        val device = Device(type = Device.TYPE_PHONE)
        fun meta(id: String) = Metadata.activelyRecorded(device = device, clientRecordId = id, clientRecordVersion = version)

        val s = p.getJSONObject("session")
        val routeJson = if (s.isNull("route")) null else s.getJSONArray("route")
        val distancesJson = p.getJSONArray("distances")
        val speedsJson = p.getJSONArray("speeds")
        val heartRatesJson = p.getJSONArray("heartRates")
        val elevationJson = if (p.isNull("elevationGained")) null else p.getJSONObject("elevationGained")

        // Refuse the whole write when a channel in the payload can't be written, instead of
        // silently dropping data and letting the caller mark the run as synced.
        val required = mutableSetOf("exercise_write")
        if (routeJson != null) required += "route_write"
        if (distancesJson.length() > 0) required += "distance_write"
        if (speedsJson.length() > 0) required += "speed_write"
        if (heartRatesJson.length() > 0) required += "heart_rate_write"
        if (elevationJson != null) required += "elevation_write"
        val missing = required.filter { it !in have }.sorted()
        if (missing.isNotEmpty()) {
            throw SecurityException("Health Connect permissions not granted: ${missing.joinToString(", ")}")
        }

        val route = if (routeJson != null) {
            ExerciseRoute(routeJson.objects().map { pt ->
                ExerciseRoute.Location(
                    time = inst(pt.ms("tMs")),
                    latitude = pt.getDouble("lat"),
                    longitude = pt.getDouble("lon"),
                    horizontalAccuracy = if (pt.has("hAccM")) Length.meters(pt.getDouble("hAccM")) else null,
                    verticalAccuracy = if (pt.has("vAccM")) Length.meters(pt.getDouble("vAccM")) else null,
                    altitude = if (pt.has("altM")) Length.meters(pt.getDouble("altM")) else null,
                )
            })
        } else null
        val session = ExerciseSessionRecord(
            startTime = inst(s.ms("startMs")), startZoneOffset = zone,
            endTime = inst(s.ms("endMs")), endZoneOffset = zone,
            metadata = meta(s.getString("clientRecordId")),
            exerciseType = ExerciseSessionRecord.EXERCISE_TYPE_RUNNING,
            title = s.optString("title").ifEmpty { null },
            notes = if (s.isNull("notes")) null else s.getString("notes"),
            segments = s.getJSONArray("pauses").objects().map {
                ExerciseSegment(inst(it.ms("startMs")), inst(it.ms("endMs")), ExerciseSegment.EXERCISE_SEGMENT_TYPE_PAUSE)
            },
            laps = s.getJSONArray("laps").objects().map {
                ExerciseLap(inst(it.ms("startMs")), inst(it.ms("endMs")), Length.meters(it.getDouble("lengthM")))
            },
            exerciseRoute = route,
        )

        val others = mutableListOf<Record>()
        distancesJson.objects().forEach {
            others += DistanceRecord(inst(it.ms("startMs")), zone, inst(it.ms("endMs")), zone, Length.meters(it.getDouble("meters")), meta(it.getString("clientRecordId")))
        }
        speedsJson.objects().forEach { r ->
            others += SpeedRecord(inst(r.ms("startMs")), zone, inst(r.ms("endMs")), zone,
                r.getJSONArray("samples").objects().map { SpeedRecord.Sample(inst(it.ms("tMs")), Velocity.metersPerSecond(it.getDouble("mps"))) },
                meta(r.getString("clientRecordId")))
        }
        heartRatesJson.objects().forEach { r ->
            others += HeartRateRecord(inst(r.ms("startMs")), zone, inst(r.ms("endMs")), zone,
                r.getJSONArray("samples").objects().map { HeartRateRecord.Sample(inst(it.ms("tMs")), it.getLong("bpm")) },
                meta(r.getString("clientRecordId")))
        }
        elevationJson?.let { e ->
            others += ElevationGainedRecord(inst(e.ms("startMs")), zone, inst(e.ms("endMs")), zone, Length.meters(e.getDouble("meters")), meta(e.getString("clientRecordId")))
        }
        // Dependent records first: if they fail, no session is written without its data.
        others.chunked(INSERT_BATCH).forEach { c.insertRecords(it) }
        c.insertRecords(listOf(session))
        call.resolve(JSObject().put("written", 1 + others.size))
    }

    /** Strength sessions (Phase 3D): one exercise session with the strength-training type. */
    @PluginMethod
    fun writeStrengthWorkout(call: PluginCall) = launch(call) {
        val c = client() ?: throw IllegalStateException("Health Connect isn't available.")
        val p = call.getObject("payload") ?: throw IllegalArgumentException("payload is required")
        val have = granted()
        if ("exercise_write" !in have) {
            throw SecurityException("Health Connect permissions not granted: exercise_write")
        }
        val version = p.getDouble("version").toLong()
        val zone = ZoneOffset.ofTotalSeconds(p.getInt("zoneOffsetMin") * 60)
        val s = p.getJSONObject("session")
        val session = ExerciseSessionRecord(
            startTime = inst(s.ms("startMs")), startZoneOffset = zone,
            endTime = inst(s.ms("endMs")), endZoneOffset = zone,
            metadata = Metadata.activelyRecorded(
                device = Device(type = Device.TYPE_PHONE),
                clientRecordId = s.getString("clientRecordId"),
                clientRecordVersion = version,
            ),
            exerciseType = ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,
            title = s.optString("title").ifEmpty { null },
            notes = if (s.isNull("notes")) null else s.getString("notes"),
            segments = emptyList(),
            laps = emptyList(),
            exerciseRoute = null,
        )
        c.insertRecords(listOf(session))
        call.resolve(JSObject().put("written", 1))
    }

    /** Record kind for IDs shaped like `trakio:<activityId>:<kind>` or `trakio:<activityId>:<kind>:<index>`. */
    private fun recordKind(clientRecordId: String): String? {
        val lastColon = clientRecordId.lastIndexOf(':')
        if (lastColon <= 0) return null
        val tail = clientRecordId.substring(lastColon + 1)
        if (tail.toIntOrNull() == null) return tail
        val prevColon = clientRecordId.lastIndexOf(':', lastColon - 1)
        if (prevColon <= 0) return null
        return clientRecordId.substring(prevColon + 1, lastColon)
    }

    @PluginMethod
    fun deleteRun(call: PluginCall) = launch(call) {
        val c = client() ?: throw IllegalStateException("Health Connect isn't available.")
        val ids = call.getArray("clientRecordIds")?.toList<String>() ?: emptyList()
        val kinds: List<Pair<String, KClass<out Record>>> = listOf(
            "session" to ExerciseSessionRecord::class, "strength" to ExerciseSessionRecord::class,
            "distance" to DistanceRecord::class, "speed" to SpeedRecord::class,
            "hr" to HeartRateRecord::class, "elevation" to ElevationGainedRecord::class,
        )
        for ((kind, type) in kinds) {
            val mine = ids.filter { recordKind(it) == kind }
            if (mine.isNotEmpty()) c.deleteRecords(type, recordIdsList = emptyList(), clientRecordIdsList = mine)
        }
        call.resolve()
    }

    // ─── Read (M10) ──────────────────────────────────────────────────────────

    private data class ReadResult<T>(val records: List<T>, val truncated: Boolean)

    private suspend fun <T : Record> readAll(
        c: HealthConnectClient,
        type: KClass<T>,
        start: Instant,
        end: Instant,
        origin: String? = null,
        limit: Int = MAX_RECORDS,
    ): ReadResult<T> {
        val out = mutableListOf<T>()
        var token: String? = null
        var truncated = false
        do {
            val response = c.readRecords(ReadRecordsRequest(
                recordType = type,
                timeRangeFilter = TimeRangeFilter.between(start, end),
                dataOriginFilter = if (origin != null) setOf(DataOrigin(origin)) else emptySet(),
                pageToken = token,
            ))
            val remaining = limit - out.size
            if (response.records.size > remaining) {
                out += response.records.take(remaining)
                truncated = true
                token = null
            } else {
                out += response.records
                token = response.pageToken
                if (token != null && out.size >= limit) {
                    truncated = true
                    token = null
                }
            }
        } while (token != null)
        return ReadResult(out, truncated)
    }

    private fun interval(o: JSObject, start: Instant, end: Instant): JSObject =
        o.put("startMs", start.toEpochMilli()).put("endMs", end.toEpochMilli())

    @PluginMethod
    fun readSessions(call: PluginCall) = launch(call) {
        val c = client() ?: throw IllegalStateException("Health Connect isn't available.")
        val have = granted()
        if ("exercise_read" !in have) throw SecurityException("exercise read not granted")
        val startMs = call.getDouble("startMs") ?: throw IllegalArgumentException("startMs is required")
        val endMs = call.getDouble("endMs") ?: throw IllegalArgumentException("endMs is required")
        if (!startMs.isFinite() || !endMs.isFinite() || endMs <= startMs) {
            throw IllegalArgumentException("startMs and endMs must be finite and endMs must be after startMs")
        }
        val from = Instant.ofEpochMilli(startMs.toLong())
        val to = Instant.ofEpochMilli(endMs.toLong())
        val own = context.packageName
        val sessionResult = readAll(c, ExerciseSessionRecord::class, from, to)
        var truncated = sessionResult.truncated
        val sessions = sessionResult.records.filter {
            (it.exerciseType == ExerciseSessionRecord.EXERCISE_TYPE_RUNNING || it.exerciseType == ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL) &&
                it.metadata.dataOrigin.packageName != own
        }
        if (sessions.size > MAX_SESSIONS) truncated = true
        val out = JSArray()
        for (s in sessions.take(MAX_SESSIONS)) {
            val origin = s.metadata.dataOrigin.packageName
            val o = JSObject()
            o.put("id", s.metadata.id)
            o.put("clientRecordId", s.metadata.clientRecordId)
            o.put("dataOrigin", origin)
            interval(o, s.startTime, s.endTime)
            o.put("exerciseType", if (s.exerciseType == ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL) "running_treadmill" else "running")
            o.put("title", s.title)
            o.put("notes", s.notes)

            // Route: a single-record read returns the data when route access is granted.
            val route = JSObject()
            val result = if ("route_read" in have) c.readRecord(ExerciseSessionRecord::class, s.metadata.id).record.exerciseRouteResult else s.exerciseRouteResult
            when (result) {
                is ExerciseRouteResult.Data -> {
                    route.put("status", "data")
                    route.put("points", JSArray(result.exerciseRoute.route.map { l ->
                        val pt = JSObject().put("tMs", l.time.toEpochMilli()).put("lat", l.latitude).put("lon", l.longitude)
                        l.horizontalAccuracy?.let { pt.put("hAccM", it.inMeters) }
                        l.verticalAccuracy?.let { pt.put("vAccM", it.inMeters) }
                        l.altitude?.let { pt.put("altM", it.inMeters) }
                        pt
                    }))
                }
                is ExerciseRouteResult.ConsentRequired -> route.put("status", "consent_required")
                else -> route.put("status", "none")
            }
            o.put("route", route)
            o.put("segments", JSArray(s.segments.map {
                val type = when (it.segmentType) {
                    ExerciseSegment.EXERCISE_SEGMENT_TYPE_PAUSE -> "pause"
                    ExerciseSegment.EXERCISE_SEGMENT_TYPE_REST -> "rest"
                    else -> "other"
                }
                interval(JSObject().put("type", type), it.startTime, it.endTime)
            }))
            o.put("laps", JSArray(s.laps.map { lap -> interval(JSObject(), lap.startTime, lap.endTime).also { j -> lap.length?.let { j.put("lengthM", it.inMeters) } } }))

            // Metrics written by the same app during the session only.
            if ("distance_read" in have) {
                val r = readAll(c, DistanceRecord::class, s.startTime, s.endTime, origin)
                if (r.truncated) truncated = true
                o.put("distance", JSArray(r.records.map {
                    interval(JSObject().put("meters", it.distance.inMeters), it.startTime, it.endTime)
                }))
            }
            if ("speed_read" in have) {
                val r = readAll(c, SpeedRecord::class, s.startTime, s.endTime, origin)
                if (r.truncated) truncated = true
                o.put("speed", JSArray(r.records.flatMap { rec ->
                    rec.samples.map { JSObject().put("tMs", it.time.toEpochMilli()).put("mps", it.speed.inMetersPerSecond) }
                }))
            }
            if ("heart_rate_read" in have) {
                val r = readAll(c, HeartRateRecord::class, s.startTime, s.endTime, origin)
                if (r.truncated) truncated = true
                o.put("heartRate", JSArray(r.records.flatMap { rec ->
                    rec.samples.map { JSObject().put("tMs", it.time.toEpochMilli()).put("bpm", it.beatsPerMinute) }
                }))
            }
            if ("cadence_read" in have) {
                val r = readAll(c, StepsCadenceRecord::class, s.startTime, s.endTime, origin)
                if (r.truncated) truncated = true
                o.put("cadence", JSArray(r.records.flatMap { rec ->
                    rec.samples.map { JSObject().put("tMs", it.time.toEpochMilli()).put("spm", it.rate) }
                }))
            }
            if ("elevation_read" in have) {
                val r = readAll(c, ElevationGainedRecord::class, s.startTime, s.endTime, origin)
                if (r.truncated) truncated = true
                val gain = r.records.sumOf { it.elevation.inMeters }
                if (gain > 0) o.put("elevationGainM", gain)
            }
            if ("calories_read" in have) {
                val r = readAll(c, TotalCaloriesBurnedRecord::class, s.startTime, s.endTime, origin)
                if (r.truncated) truncated = true
                val kcal = r.records.sumOf { it.energy.inKilocalories }
                if (kcal > 0) o.put("caloriesKcal", kcal)
            }
            out.put(o)
        }
        call.resolve(JSObject().put("sessions", out).put("truncated", truncated))
    }

    companion object {
        const val PROVIDER = "com.google.android.apps.healthdata"
        private const val INSERT_BATCH = 100
        private const val MAX_SESSIONS = 200
        private const val MAX_RECORDS = 10_000
    }
}
