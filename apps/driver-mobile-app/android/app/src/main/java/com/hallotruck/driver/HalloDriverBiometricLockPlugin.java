package com.hallotruck.driver;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Optional local privacy lock for an already authenticated Driver. No credentials are stored. */
@CapacitorPlugin(name = "HalloDriverBiometricLock")
public class HalloDriverBiometricLockPlugin extends Plugin {
    private volatile String unlockedAccount;
    private volatile boolean foreground = true;
    private BiometricPrompt prompt;
    private PluginCall pending;

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences("hallo-driver-biometric-lock", Context.MODE_PRIVATE);
    }

    private String account(PluginCall call) {
        String id = call.getString("userId");
        if (id == null || !id.matches("[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")) {
            call.reject("A signed-in Driver account is required.", "BIOMETRIC_INVALID_ACCOUNT");
            return null;
        }
        return id;
    }

    private boolean available() {
        return BiometricManager.from(getContext()).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
            == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private JSObject status(String id) {
        boolean enabled = preferences().getBoolean(id, false);
        JSObject result = new JSObject();
        result.put("enabled", enabled);
        result.put("available", available());
        result.put("locked", enabled && !id.equals(unlockedAccount));
        return result;
    }

    @PluginMethod public void getStatus(PluginCall call) {
        String id = account(call);
        if (id != null) call.resolve(status(id));
    }

    @PluginMethod public void unlock(PluginCall call) {
        String id = account(call);
        if (id != null) getActivity().runOnUiThread(() -> authenticate(call, id, null));
    }

    @PluginMethod public void setEnabled(PluginCall call) {
        String id = account(call);
        Boolean enabled = call.getBoolean("enabled");
        if (id == null) return;
        if (enabled == null) { call.reject("Choose ON or OFF.", "BIOMETRIC_INVALID_REQUEST"); return; }
        getActivity().runOnUiThread(() -> authenticate(call, id, enabled));
    }

    /** Used only after Supabase sign-out; does not unlock an authenticated session. */
    @PluginMethod public void forgetAccount(PluginCall call) {
        String id = account(call);
        if (id == null) return;
        getActivity().runOnUiThread(() -> {
            if (id.equals(unlockedAccount)) unlockedAccount = null;
            preferences().edit().remove(id).apply();
            call.resolve();
        });
    }

    private void authenticate(PluginCall call, String id, Boolean enabled) {
        if (pending != null) { call.reject("Fingerprint is already open.", "BIOMETRIC_BUSY"); return; }
        if (!foreground || !available()) { call.reject("Set up a strong biometric in Android Settings.", "BIOMETRIC_UNAVAILABLE"); return; }
        pending = call;
        prompt = new BiometricPrompt(getActivity(), ContextCompat.getMainExecutor(getContext()),
            new BiometricPrompt.AuthenticationCallback() {
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    if (pending != call) return;
                    pending = null;
                    prompt = null;
                    if (!foreground) { call.reject("App is in the background.", "BIOMETRIC_CANCELLED"); return; }
                    if (enabled != null) preferences().edit().putBoolean(id, enabled).apply();
                    unlockedAccount = id;
                    call.resolve(status(id));
                }
                @Override public void onAuthenticationError(int errorCode, CharSequence message) {
                    if (pending != call) return;
                    pending = null;
                    prompt = null;
                    call.reject("Fingerprint was not completed.", "BIOMETRIC_CANCELLED");
                }
            });
        String title = call.getString("title", "Unlock HALLO Driver");
        String cancel = call.getString("cancel", "Cancel");
        try {
            prompt.authenticate(new BiometricPrompt.PromptInfo.Builder().setTitle(title)
                .setNegativeButtonText(cancel).setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG).build());
        } catch (Exception error) {
            pending = null;
            prompt = null;
            call.reject("Fingerprint is unavailable.", "BIOMETRIC_UNAVAILABLE");
        }
    }

    private void lock() {
        unlockedAccount = null;
        PluginCall call = pending;
        BiometricPrompt activePrompt = prompt;
        pending = null;
        prompt = null;
        if (activePrompt != null) activePrompt.cancelAuthentication();
        if (call != null) call.reject("Fingerprint was closed.", "BIOMETRIC_CANCELLED");
    }
    // The biometric dialog can pause the Activity without moving it to the background.
    @Override protected void handleOnStop() { foreground = false; lock(); }
    @Override protected void handleOnStart() { foreground = true; }
    @Override protected void handleOnDestroy() { foreground = false; lock(); }
}
