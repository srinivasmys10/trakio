# Real FIT files for import tests

Recorded by real devices; used to check the FIT import against what the
watch itself reported. They come from the test suite of
[python-fitparse](https://github.com/dtcooper/python-fitparse) (MIT licence).
`realFitFiles.ts` holds the same bytes as base64 so tests need no file access.
The `.fit` files are also handy for trying **Import file** by hand.

| File | Device | What it covers | Watch's own numbers |
| --- | --- | --- | --- |
| `garmin-run-gps-hr.fit` | Garmin (2013) | Outdoor run, GPS + heart rate, smart recording (points every 1–50 s), 5 laps | 4 835.38 m, 43:45 elapsed, avg HR 147 |
| `garmin-footpod-no-gps.fit` | Garmin Forerunner + foot pod | No GPS: distance and cadence from a foot pod, HR, one timer pause, compressed timestamps | 10 248.67 m, 1:02:53 timer, avg HR 170, avg cadence 88 /foot |
| `garmin-cycling.fit` | Garmin Edge | A cycling ride (must be rejected), several timer pauses | — |
| `sdk-activity-short.fit` | FIT SDK example | 14-second activity | 5.73 m |

Do not add files containing your own routes here: they reveal where you run.
