package com.sociallize.app;

import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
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

@CapacitorPlugin(name = "GoogleLogin")
public class GoogleLoginPlugin extends Plugin {
    @PluginMethod
    public void signIn(PluginCall call) {
        String clientId = call.getString("clientId");
        String nonce = call.getString("nonce");
        if (clientId == null || nonce == null) {
            call.reject("Missing Google configuration");
            return;
        }
        var option = new GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build();
        var request = new GetCredentialRequest.Builder().addCredentialOption(option).build();
        var activity = getActivity();
        CredentialManager.create(activity).getCredentialAsync(activity, request, null,
                activity::runOnUiThread, new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(GetCredentialResponse result) {
                        try {
                            var token = GoogleIdTokenCredential.createFrom(result.getCredential().getData());
                            var response = new JSObject();
                            response.put("credential", token.getIdToken());
                            call.resolve(response);
                        } catch (Exception invalid) {
                            call.reject("Invalid Google response");
                        }
                    }

                    @Override
                    public void onError(GetCredentialException error) {
                        call.reject("Google sign-in failed",
                                error instanceof GetCredentialCancellationException ? "CANCELED" : "FAILED");
                    }
                });
    }
}
