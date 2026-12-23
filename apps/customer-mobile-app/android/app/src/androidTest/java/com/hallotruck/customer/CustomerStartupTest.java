package com.hallotruck.customer;

import static org.junit.Assert.*;
import android.Manifest;
import android.content.pm.PackageManager;
import androidx.core.content.ContextCompat;
import androidx.test.core.app.ActivityScenario;
import androidx.test.espresso.Espresso;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class CustomerStartupTest {
    private String js(ActivityScenario<MainActivity> scenario, String script) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> value = new AtomicReference<>();
        scenario.onActivity(activity -> activity.customerWebView().evaluateJavascript(script, result -> {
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
        fail("Bundled Customer page did not become ready: " + js(scenario,"document.body.innerText"));
    }
    @Test public void bundledLoginInformationAndNativeBack() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            untilTrue(scenario,"!!document.querySelector('.customer-entry-google')");
            assertEquals("\"HALLO Shipper\"", js(scenario,"document.title"));
            scenario.onActivity(activity -> assertEquals("com.hallotruck.customer.preview", activity.getPackageName()));
            assertEquals("\"android\"", js(scenario,"window.Capacitor.getPlatform()"));
            assertEquals("\"https://localhost\"", js(scenario,"location.origin"));
            assertEquals("true", js(scenario,"window.Capacitor.isPluginAvailable('HalloGoogleSignIn')"));
            assertEquals("true", js(scenario,"window.Capacitor.isPluginAvailable('HalloBiometricLock')"));
            js(scenario,"window.__biometricStatus=null; window.Capacitor.Plugins.HalloBiometricLock.getStatus({userId:'00000000-0000-4000-8000-000000000001'}).then(value=>window.__biometricStatus=value)");
            untilTrue(scenario,"window.__biometricStatus !== null");
            assertEquals("true", js(scenario,"window.__biometricStatus.enabled===false && window.__biometricStatus.locked===false && typeof window.__biometricStatus.available==='boolean'"));
            js(scenario,"window.__biometricInvalid=null; window.Capacitor.Plugins.HalloBiometricLock.unlock({userId:'invalid'}).then(()=>window.__biometricInvalid='unexpected-success',error=>window.__biometricInvalid=error.code)");
            untilTrue(scenario,"window.__biometricInvalid !== null");
            assertEquals("\"BIOMETRIC_INVALID_ACCOUNT\"", js(scenario,"window.__biometricInvalid"));
            js(scenario,"window.__googleBridgeValidation = null; window.Capacitor.Plugins.HalloGoogleSignIn.signIn({nonce:'invalid'}).then(() => window.__googleBridgeValidation='unexpected-success', error => window.__googleBridgeValidation=error.code)");
            untilTrue(scenario,"window.__googleBridgeValidation !== null");
            assertEquals("\"GOOGLE_SIGN_IN_INVALID_REQUEST\"", js(scenario,"window.__googleBridgeValidation"));
            assertEquals("\"https://localhost\"", js(scenario,"location.origin"));
            scenario.onActivity(activity -> assertEquals("Location is requested only on user action", PackageManager.PERMISSION_DENIED,
                ContextCompat.checkSelfPermission(activity, Manifest.permission.ACCESS_FINE_LOCATION)));
            js(scenario,"document.querySelector('button.customer-information-link').click()");
            untilTrue(scenario,"!!document.querySelector('dialog[open]')");
            assertEquals("true", js(scenario,"document.querySelector('dialog[open]').innerText.includes('Telebirr')"));
            Espresso.pressBack();
            untilTrue(scenario,"!document.querySelector('dialog[open]')");
            assertEquals("true", js(scenario,"!!document.querySelector('.customer-entry-google')"));
        }
    }
}
