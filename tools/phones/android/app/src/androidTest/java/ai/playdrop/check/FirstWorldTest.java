package ai.playdrop.check;

import android.app.Instrumentation;
import android.content.Intent;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import static org.junit.Assert.*;

public class FirstWorldTest {
    @Test public void survivalAndStyle() throws Exception {
        Instrumentation lab = InstrumentationRegistry.getInstrumentation();
        Game app = (Game)lab.startActivitySync(new Intent(lab.getTargetContext(), Game.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        try {
            for (String step : new String[] {"start", "mine", "looks", "free", "voxel", "back", "pass"}) {
                long deadline = SystemClock.elapsedRealtime() + 45000;
                while (!app.status.startsWith(step + " ") && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(150);
                assertTrue("Waiting for " + step + ", saw " + app.status, app.status.startsWith(step + " "));
                if (step.equals("pass")) break;
                String[] point = app.status.split(" ");
                float[] xy = new float[2];
                lab.runOnMainSync(() -> {
                    int[] origin = new int[2];
                    app.page.getLocationOnScreen(origin);
                    xy[0] = origin[0] + Float.parseFloat(point[1]) * app.page.getWidth();
                    xy[1] = origin[1] + Float.parseFloat(point[2]) * app.page.getHeight();
                });
                long down = SystemClock.uptimeMillis();
                send(lab, down, MotionEvent.ACTION_DOWN, xy);
                SystemClock.sleep(step.equals("mine") ? 5600 : 95);
                send(lab, down, MotionEvent.ACTION_UP, xy);
                SystemClock.sleep(400);
            }
        } finally {
            lab.runOnMainSync(app::finish);
        }
    }

    private void send(Instrumentation lab, long down, int action, float[] xy) {
        MotionEvent event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, xy[0], xy[1], 0);
        event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        try { lab.sendPointerSync(event); } finally { event.recycle(); }
    }
}
