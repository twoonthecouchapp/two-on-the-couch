package io.github.twoonthecouch;

import android.os.Build;
import android.view.HapticFeedbackConstants;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/* A short buzz on a few moments. Uses the view's own haptic feedback: no permission, and it follows the phone's touch vibration setting. */
@CapacitorPlugin(name = "SaHaptic")
public class SaHapticPlugin extends Plugin {
    @PluginMethod
    public void buzz(PluginCall call) {
        final boolean strong = Boolean.TRUE.equals(call.getBoolean("strong", false));
        getActivity().runOnUiThread(() -> {
            int type = strong ? HapticFeedbackConstants.LONG_PRESS
                : Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY;
            getBridge().getWebView().performHapticFeedback(type);
            call.resolve();
        });
    }
}
