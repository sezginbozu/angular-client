package com.sociallize.app;

import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ShareTarget")
public class ShareTargetPlugin extends Plugin {
    @PluginMethod
    public void take(PluginCall call) {
        call.resolve(read(getActivity().getIntent()));
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        JSObject share = read(intent);
        if (share.has("text")) notifyListeners("sharedText", share, true);
    }

    private JSObject read(Intent intent) {
        var result = new JSObject();
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return result;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        intent.removeExtra(Intent.EXTRA_TEXT);
        if (text != null && text.length() <= 8192) result.put("text", text);
        return result;
    }
}
