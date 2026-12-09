package app.saed.worker;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SaedNative")
public class SaedNative extends Plugin {
    @PluginMethod
    public void start(PluginCall call) {
        Context c = getContext();
        SharedPreferences p = c.getSharedPreferences("saed", Context.MODE_PRIVATE);
        p.edit()
            .putString("url", call.getString("url", ""))
            .putString("anon", call.getString("anon", ""))
            .putString("worker", call.getString("worker", ""))
            .putString("key", call.getString("key", ""))
            .putString("ws", call.getString("ws", "00:00"))
            .putString("we", call.getString("we", "23:59"))
            .putBoolean("on", true)
            .apply();
        try {
            ContextCompat.startForegroundService(c, new Intent(c, SaedService.class));
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context c = getContext();
        c.getSharedPreferences("saed", Context.MODE_PRIVATE).edit().putBoolean("on", false).apply();
        c.stopService(new Intent(c, SaedService.class));
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        SharedPreferences p = getContext().getSharedPreferences("saed", Context.MODE_PRIVATE);
        JSObject o = new JSObject();
        o.put("on", p.getBoolean("on", false));
        o.put("sentAt", p.getLong("sentAt", 0));
        o.put("code", p.getInt("code", 0));
        o.put("err", p.getString("err", ""));
        o.put("fixes", p.getInt("fixes", 0));
        call.resolve(o);
    }
}
