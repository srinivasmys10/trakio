package com.trakio.app.health;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import com.trakio.app.R;

/**
 * Health Connect requires an activity that explains how the app uses health
 * data (permission rationale; on Android 14+ also "permission usage"). It opens
 * Trakio's privacy policy and closes. URL: res/values/strings.xml trakio_privacy_url.
 */
public class HealthPermissionsRationaleActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(getString(R.string.trakio_privacy_url))));
        } catch (RuntimeException ignored) {
            // No browser: nothing else to show.
        }
        finish();
    }
}
