package com.nextorder.app;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(NextOrderVaultPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
