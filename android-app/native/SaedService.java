package app.saed.worker;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class SaedService extends Service implements LocationListener {
    private static final String CH = "saed_track";
    private LocationManager lm;
    private PowerManager.WakeLock wl;
    private final ExecutorService ex = Executors.newSingleThreadExecutor();
    private final List<double[]> queue = new ArrayList<>();
    private long lastQueued = 0;
    private SharedPreferences prefs;

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        prefs = getSharedPreferences("saed", Context.MODE_PRIVATE);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (!prefs.getBoolean("on", false)) { stopSelf(); return START_NOT_STICKY; }
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CH, "Saed location", NotificationManager.IMPORTANCE_LOW));
        }
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this);
        Notification n = b.setContentTitle("ساعد — لوکیشن شیئرنگ / مشاركة الموقع")
            .setContentText("لوکیشن جا رہی ہے / الموقع يُرسل أثناء الدوام")
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setOngoing(true).setContentIntent(pi).build();
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(7, n, 8 /* FOREGROUND_SERVICE_TYPE_LOCATION */);
            else startForeground(7, n);
        } catch (Exception e) { prefs.edit().putString("err", "fg:" + e.getMessage()).apply(); }
        if (wl == null) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "saed:track");
            wl.acquire();
        }
        lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        try { lm.removeUpdates(this); } catch (Exception ignored) {}
        try {
            for (String pr : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                if (lm.getAllProviders().contains(pr)) lm.requestLocationUpdates(pr, 30000L, 0f, this, Looper.getMainLooper());
            }
        } catch (SecurityException e) {
            prefs.edit().putString("err", "perm:" + e.getMessage()).apply();
        } catch (Exception e) {
            prefs.edit().putString("err", "loc:" + e.getMessage()).apply();
        }
        return START_STICKY;
    }

    private boolean inHours() {
        try {
            Calendar c = Calendar.getInstance();
            String cur = String.format("%02d:%02d", c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE));
            String s = prefs.getString("ws", "00:00"), e = prefs.getString("we", "23:59");
            if (s.compareTo(e) <= 0) return cur.compareTo(s) >= 0 && cur.compareTo(e) < 0;
            return cur.compareTo(s) >= 0 || cur.compareTo(e) < 0;
        } catch (Exception ex) { return true; }
    }

    @Override public void onLocationChanged(Location l) {
        prefs.edit().putInt("fixes", prefs.getInt("fixes", 0) + 1).apply();
        long now = System.currentTimeMillis();
        if (now - lastQueued < 25000 || !inHours()) return;
        lastQueued = now;
        final double[] pt = new double[]{now, l.getLatitude(), l.getLongitude(), l.hasAccuracy() ? Math.round(l.getAccuracy()) : 0};
        ex.execute(() -> {
            synchronized (queue) { queue.add(pt); while (queue.size() > 300) queue.remove(0); }
            flush();
        });
    }

    private void flush() {
        String url = prefs.getString("url", ""), anon = prefs.getString("anon", "");
        String worker = prefs.getString("worker", ""), key = prefs.getString("key", "");
        while (true) {
            double[] p;
            synchronized (queue) { if (queue.isEmpty()) return; p = queue.get(0); }
            int code = 0;
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(url + "/rest/v1/rpc/track_push").openConnection();
                c.setRequestMethod("POST"); c.setConnectTimeout(15000); c.setReadTimeout(20000); c.setDoOutput(true);
                c.setRequestProperty("apikey", anon);
                c.setRequestProperty("Authorization", "Bearer " + anon);
                c.setRequestProperty("Content-Type", "application/json");
                String body = "{\"p_worker\":\"" + worker + "\",\"p_key\":\"" + key + "\",\"p_t\":" + (long) p[0] +
                    ",\"p_lat\":" + p[1] + ",\"p_lng\":" + p[2] + ",\"p_acc\":" + (int) p[3] + "}";
                try (OutputStream os = c.getOutputStream()) { os.write(body.getBytes("UTF-8")); }
                code = c.getResponseCode();
                c.disconnect();
            } catch (Exception e) {
                prefs.edit().putString("err", "net:" + e.getClass().getSimpleName()).apply();
                return;
            }
            if (code >= 200 && code < 300) {
                synchronized (queue) { if (!queue.isEmpty()) queue.remove(0); }
                prefs.edit().putLong("sentAt", System.currentTimeMillis()).putInt("code", code).putString("err", "").apply();
            } else {
                prefs.edit().putInt("code", code).putString("err", "http" + code).apply();
                if (code >= 400 && code < 500) { synchronized (queue) { if (!queue.isEmpty()) queue.remove(0); } }
                else return;
            }
        }
    }

    @Override public void onDestroy() {
        try { if (lm != null) lm.removeUpdates(this); } catch (Exception ignored) {}
        try { if (wl != null && wl.isHeld()) wl.release(); } catch (Exception ignored) {}
        ex.shutdown();
        super.onDestroy();
    }

    @Override public void onStatusChanged(String p, int s, Bundle e) {}
    @Override public void onProviderEnabled(String p) {}
    @Override public void onProviderDisabled(String p) {}
}
