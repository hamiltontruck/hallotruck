package com.hallotruck.customer;

import com.getcapacitor.BridgeActivity;

/** Capacitor SystemBars owns system-bar and keyboard insets; do not apply them twice. */
public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(HalloGoogleSignInPlugin.class);
        registerPlugin(HalloBiometricLockPlugin.class);
        super.onCreate(savedInstanceState);
    }
    public android.webkit.WebView customerWebView() { return bridge.getWebView(); }
}
