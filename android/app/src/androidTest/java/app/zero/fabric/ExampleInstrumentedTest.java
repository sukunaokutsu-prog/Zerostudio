package app.zero.fabric;

import static org.junit.Assert.assertEquals;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * Instrumented tests for the ZERO shell, running on an Android device.
 */
@RunWith(AndroidJUnit4.class)
public class ExampleInstrumentedTest {

    @Test
    public void packageName_isZeroFabric() {
        final var context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("app.zero.fabric", context.getPackageName());
    }
}
