package app.saed.worker;

import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SaedNative.class);
        super.onCreate(savedInstanceState);
        // resume background tracking whenever the app is opened, if the worker left sharing on
        try {
            if (getSharedPreferences("saed", Context.MODE_PRIVATE).getBoolean("on", false)) {
                ContextCompat.startForegroundService(this, new Intent(this, SaedService.class));
            }
        } catch (Exception ignored) {}
    }
}
