package com.hallotruck.driver;

import android.os.CancellationSignal;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/** Uses Android's account picker. Never launches a browser or collects Google passwords. */
@CapacitorPlugin(name = "HalloDriverGoogleSignIn")
public class HalloDriverGoogleSignInPlugin extends Plugin {
    // Public Web OAuth audience already configured for HALLO Supabase Google Auth.
    private static final String WEB_CLIENT_ID =
        "203556584043-1dqqr9sjvkad6pbt0iq57irmf2jjgje3.apps.googleusercontent.com";
    private PluginCall pending;
    private CancellationSignal cancellation;

    @PluginMethod
    public void signIn(PluginCall call) {
        String nonce = call.getString("nonce");
        if (nonce == null || !nonce.matches("[0-9a-f]{64}")) {
            call.reject("Google sign-in nonce is required.", "GOOGLE_SIGN_IN_INVALID_REQUEST");
            return;
        }
        getActivity().runOnUiThread(() -> startSignIn(call, nonce));
    }

    private void startSignIn(PluginCall call, String nonce) {
        if (pending != null) {
            call.reject("Google sign-in is already open.", "GOOGLE_SIGN_IN_BUSY");
            return;
        }
        pending = call;
        cancellation = new CancellationSignal();
        try {
            GetSignInWithGoogleOption option = new GetSignInWithGoogleOption.Builder(WEB_CLIENT_ID)
                .setNonce(nonce).build();
            GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(option).build();
            CredentialManager.create(getContext()).getCredentialAsync(
                getActivity(), request, cancellation, ContextCompat.getMainExecutor(getContext()),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(GetCredentialResponse response) {
                        if (pending != call) return;
                        try {
                            Credential credential = response.getCredential();
                            if (!(credential instanceof CustomCredential)
                                || !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                                throw new IllegalStateException("Unexpected credential type");
                            }
                            String token = GoogleIdTokenCredential.createFrom(credential.getData()).getIdToken();
                            JSObject result = new JSObject();
                            result.put("idToken", token);
                            clearPending();
                            call.resolve(result);
                        } catch (Exception error) {
                            reject(call, "GOOGLE_SIGN_IN_INVALID_CREDENTIAL");
                        }
                    }

                    @Override
                    public void onError(GetCredentialException error) {
                        reject(call, error instanceof GetCredentialCancellationException
                            ? "GOOGLE_SIGN_IN_CANCELLED" : "GOOGLE_SIGN_IN_UNAVAILABLE");
                    }
                });
        } catch (Exception error) {
            reject(call, "GOOGLE_SIGN_IN_UNAVAILABLE");
        }
    }

    private void clearPending() {
        pending = null;
        cancellation = null;
    }

    private void reject(PluginCall call, String code) {
        if (pending != call) return;
        clearPending();
        call.reject("Google sign-in could not be completed.", code);
    }

    @Override
    protected void handleOnDestroy() {
        PluginCall call = pending;
        CancellationSignal signal = cancellation;
        clearPending();
        if (signal != null) signal.cancel();
        if (call != null) call.reject("Google sign-in was closed.", "GOOGLE_SIGN_IN_CANCELLED");
    }
}
