package com.hallotruck.driver;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(HalloDriverGoogleSignInPlugin.class);
        registerPlugin(HalloDriverBiometricLockPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
