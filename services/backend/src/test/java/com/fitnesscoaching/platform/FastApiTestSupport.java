package com.fitnesscoaching.platform;

import java.nio.file.Path;

/** Optional isolated Python for local CI parity; Actions keeps using its freshly created .venv. */
final class FastApiTestSupport {
    private FastApiTestSupport() { }

    static String pythonExecutable(Path service) {
        String configured = System.getProperty("fitness.test.python");
        return configured != null && !configured.isBlank() ? configured
                : service.resolve(System.getProperty("os.name").toLowerCase().contains("win")
                        ? ".venv/Scripts/python.exe" : ".venv/bin/python").toString();
    }
}
