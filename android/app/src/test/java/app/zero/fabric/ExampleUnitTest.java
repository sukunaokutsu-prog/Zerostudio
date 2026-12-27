package app.zero.fabric;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/**
 * Local unit tests for the ZERO Android shell.
 */
public class ExampleUnitTest {

    @Test
    public void addition_isCorrect() {
        assertEquals(4, 2 + 2);
    }

    @Test
    public void zeroFabricPackageShape_isValid() {
        // Sanity check the ZERO-FABRIC package convention used by the shell.
        final String expected = "app.zero.fabric";
        assertEquals("app.zero.", expected.substring(0, "app.zero.".length()));
        assertTrue(expected.endsWith("fabric"));
    }
}
