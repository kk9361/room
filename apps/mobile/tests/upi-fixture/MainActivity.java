package com.roommate.upifixture;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Emulator-only Intent handler. No network, bank callback or funds movement. */
public class MainActivity extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(30, 60, 30, 30);
        Uri uri = getIntent().getData();
        String[] lines = {"UPI test handoff", "No money moves. No bank verification is simulated.",
            "Receiver: " + uri.getQueryParameter("pn"), "UPI: " + uri.getQueryParameter("pa"),
            "Amount: " + uri.getQueryParameter("am"), "Reference: " + uri.getQueryParameter("tr")};
        for (String line : lines) {
            TextView text = new TextView(this);
            text.setText(line); text.setTextSize(20); text.setPadding(0, 12, 0, 12);
            layout.addView(text);
        }
        Button back = new Button(this);
        back.setText("Return to RoomMate");
        back.setOnClickListener(view -> finish());
        layout.addView(back);
        setContentView(layout);
    }
}
