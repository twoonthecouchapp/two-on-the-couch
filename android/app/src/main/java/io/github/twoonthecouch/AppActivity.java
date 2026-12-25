package io.github.twoonthecouch;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

/* The actual app. The home screen icon is an alias of this (see AndroidManifest), so the icon can be chosen in the settings. */
public class AppActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SaIconPlugin.class);
        registerPlugin(SaHapticPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
