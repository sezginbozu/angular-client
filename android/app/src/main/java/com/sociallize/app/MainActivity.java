package com.sociallize.app;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle state) {
        registerPlugin(GoogleLoginPlugin.class);
        super.onCreate(state);
    }
}
