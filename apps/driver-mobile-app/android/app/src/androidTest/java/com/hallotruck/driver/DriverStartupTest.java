package com.hallotruck.driver;

import static org.junit.Assert.*;
import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.test.core.app.ActivityScenario;
import androidx.test.espresso.Espresso;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class DriverStartupTest {
    private String js(ActivityScenario<MainActivity> scenario, String script) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> value = new AtomicReference<>();
        scenario.onActivity(activity -> activity.getBridge().getWebView().evaluateJavascript(script, result -> {
            value.set(result); done.countDown();
        }));
        assertTrue("WebView JavaScript callback", done.await(5, TimeUnit.SECONDS));
        return value.get();
    }
    private void untilTrue(ActivityScenario<MainActivity> scenario, String script) throws Exception {
        for (int i=0; i<60; i++) {
            if ("true".equals(js(scenario,script))) return;
            Thread.sleep(500);
        }
        fail("Bundled Driver page did not become ready: " + js(scenario,"document.body.innerText"));
    }
    @Test public void bundledLoginAndNativePluginValidation() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            untilTrue(scenario,"!!document.querySelector('.driver-auth-google')");
            scenario.onActivity(activity -> {
                var decor = activity.getWindow().getDecorView();
                assertTrue("Dark status icons are visible over the light Driver background",
                    WindowCompat.getInsetsController(activity.getWindow(), decor).isAppearanceLightStatusBars());
                if (Build.VERSION.SDK_INT >= 35) {
                    var insets = ViewCompat.getRootWindowInsets(decor);
                    assertNotNull("Android reports the status bar insets", insets);
                    var statusBar = insets.getInsets(WindowInsetsCompat.Type.statusBars());
                    assertTrue("The system status bar is visible", statusBar.top > 0);
                    int[] webLocation = new int[2];
                    int[] decorLocation = new int[2];
                    activity.getBridge().getWebView().getLocationOnScreen(webLocation);
                    decor.getLocationOnScreen(decorLocation);
                    assertTrue("Driver content starts below the phone status bar",
                        webLocation[1] - decorLocation[1] >= statusBar.top);
                }
            });
            assertEquals("\"HALLO Driver\"", js(scenario,"document.title"));
            scenario.onActivity(activity -> assertEquals("com.hallotruck.driver.preview", activity.getPackageName()));
            assertEquals("\"android\"", js(scenario,"window.Capacitor.getPlatform()"));
            assertEquals("\"https://localhost\"", js(scenario,"location.origin"));
            assertEquals("true", js(scenario,"window.Capacitor.isPluginAvailable('HalloDriverGoogleSignIn')"));
            assertEquals("true", js(scenario,"window.Capacitor.isPluginAvailable('HalloDriverBiometricLock')"));
            js(scenario,"window.__biometricStatus=null; window.Capacitor.Plugins.HalloDriverBiometricLock.getStatus({userId:'00000000-0000-4000-8000-000000000001'}).then(value=>window.__biometricStatus=value)");
            untilTrue(scenario,"window.__biometricStatus !== null");
            assertEquals("true", js(scenario,"window.__biometricStatus.enabled===false && window.__biometricStatus.locked===false && typeof window.__biometricStatus.available==='boolean'"));
            js(scenario,"window.__biometricInvalid=null; window.Capacitor.Plugins.HalloDriverBiometricLock.unlock({userId:'invalid'}).then(()=>window.__biometricInvalid='unexpected-success',error=>window.__biometricInvalid=error.code)");
            untilTrue(scenario,"window.__biometricInvalid !== null");
            assertEquals("\"BIOMETRIC_INVALID_ACCOUNT\"", js(scenario,"window.__biometricInvalid"));
            js(scenario,"window.__googleBridgeValidation = null; window.Capacitor.Plugins.HalloDriverGoogleSignIn.signIn({nonce:'invalid'}).then(() => window.__googleBridgeValidation='unexpected-success', error => window.__googleBridgeValidation=error.code)");
            untilTrue(scenario,"window.__googleBridgeValidation !== null");
            assertEquals("\"GOOGLE_SIGN_IN_INVALID_REQUEST\"", js(scenario,"window.__googleBridgeValidation"));
            assertEquals("\"https://localhost\"", js(scenario,"location.origin"));
            scenario.onActivity(activity -> assertEquals("Location is requested only on user action", PackageManager.PERMISSION_DENIED,
                ContextCompat.checkSelfPermission(activity, Manifest.permission.ACCESS_FINE_LOCATION)));
        }
    }
}
