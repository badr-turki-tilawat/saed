const fs = require('fs'), path = require('path');
const root = path.join(__dirname, 'android', 'app', 'src', 'main');
if (!fs.existsSync(root)) { console.log('no android project yet'); process.exit(0); }
const dst = path.join(root, 'java', 'app', 'saed', 'worker');
fs.mkdirSync(dst, { recursive: true });
for (const f of ['SaedNative.java', 'SaedService.java', 'MainActivity.java']) fs.copyFileSync(path.join(__dirname, 'native', f), path.join(dst, f));
const mp = path.join(root, 'AndroidManifest.xml');
let m = fs.readFileSync(mp, 'utf8');
if (!m.includes('SaedService')) {
  m = m.replace('</application>', '    <service android:name=".SaedService" android:enabled="true" android:exported="false" android:foregroundServiceType="location" />\n    </application>');
  const perms = ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACCESS_BACKGROUND_LOCATION', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_LOCATION', 'POST_NOTIFICATIONS', 'WAKE_LOCK', 'INTERNET', 'RECEIVE_BOOT_COMPLETED'];
  const add = perms.filter(p => !m.includes('android.permission.' + p + '"')).map(p => '    <uses-permission android:name="android.permission.' + p + '" />').join('\n');
  m = m.replace('</manifest>', add + '\n</manifest>');
  fs.writeFileSync(mp, m);
}
console.log('saed native patched');
