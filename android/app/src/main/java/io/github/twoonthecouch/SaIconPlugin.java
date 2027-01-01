package io.github.twoonthecouch;

import android.content.ComponentName;
import android.content.pm.PackageManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/* Choose which app icon is on the home screen: exactly one alias is enabled. */
@CapacitorPlugin(name = "SaIcon")
public class SaIconPlugin extends Plugin {
    private static final String[][] ICONS = {
        {"standaard", ".MainActivity"}, {"licht", ".IconLicht"}, {"zwart", ".IconZwart"}, {"goud", ".IconGoud"}, {"oranje", ".IconOranje"}, {"me", ".IconMe"},
        {"standaard_bb", ".IconStandaardBb"}, {"standaard_pp", ".IconStandaardPp"}, {"licht_bb", ".IconLichtBb"}, {"licht_pp", ".IconLichtPp"},
        {"zwart_bb", ".IconZwartBb"}, {"zwart_pp", ".IconZwartPp"},
        {"blauw", ".IconBlauw"}, {"paars", ".IconPaars"}, {"roze", ".IconRoze"}, {"zonsondergang", ".IconZonsondergang"}, {"retro", ".IconRetro"}, {"popcorn", ".IconPopcorn"},
        {"testbeeld", ".IconTestbeeld"}, {"klapper", ".IconKlapper"}, {"doek", ".IconDoek"}, {"hart", ".IconHart"}};

    // the names in the manifest start with the namespace; the package itself can differ (the test app ends in .test)
    private static final String BASE = "io.github.twoonthecouch";
    private ComponentName comp(String cls) { return new ComponentName(getContext().getPackageName(), BASE + cls); }

    private boolean on(PackageManager pm, String cls, boolean dflt) {
        int st = pm.getComponentEnabledSetting(comp(cls));
        if (st == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT) return dflt;
        return st == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    }

    @PluginMethod
    public void get(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        String cur = "standaard";
        for (String[] ic : ICONS) if (on(pm, ic[1], ic[0].equals("standaard"))) { cur = ic[0]; break; }
        JSObject r = new JSObject(); r.put("icon", cur); call.resolve(r);
    }

    @PluginMethod
    public void set(PluginCall call) {
        String want = call.getString("icon", "standaard");
        String target = null;
        for (String[] ic : ICONS) if (ic[0].equals(want)) target = ic[1];
        if (target == null) { call.reject("unknown icon"); return; }
        PackageManager pm = getContext().getPackageManager();
        // enable the new one first, then disable the rest: there is always at least one icon
        try {
            pm.setComponentEnabledSetting(comp(target), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
            for (String[] ic : ICONS) if (!ic[1].equals(target))
                pm.setComponentEnabledSetting(comp(ic[1]), PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
        } catch (RuntimeException e) { call.reject(String.valueOf(e.getMessage())); return; }   // a message in the app instead of a crash
        JSObject r = new JSObject(); r.put("icon", want); call.resolve(r);
    }
}
