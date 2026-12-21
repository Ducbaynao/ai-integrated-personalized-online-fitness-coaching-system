package com.fitnesscoaching.platform;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.io.IOException;

import static org.assertj.core.api.Assertions.assertThat;

class V59PowerShellTest {
    @ParameterizedTest
    @ValueSource(strings = {"tools/backup-system.ps1", "tools/restore-system.ps1"})
    void windowsPowerShellUsesItsOwnModules(String script) throws IOException {
        var child = new ProcessBuilder(script, "-ContainerName", "isolated");
        child.environment().put("PSModulePath", "C:\\PowerShell\\7\\Modules");
        child.environment().put("DRILL_TEST_MARKER", "keep");

        var prepared = V59BackupRestoreDrillIntegrationTest.prepareScript(child, true);

        assertThat(prepared.command()).containsExactly("powershell.exe", "-NoProfile", "-ExecutionPolicy",
                "Bypass", "-File", script, "-ContainerName", "isolated");
        assertThat(prepared.environment().get("PSModulePath")).isNull();
        assertThat(prepared.environment().get("DRILL_TEST_MARKER")).isEqualTo("keep");
    }

    @Test
    void windowsModulePathIsCaseInsensitive() throws IOException {
        var child = new ProcessBuilder("tools/restore-system.ps1");
        child.environment().put("PSMODULEPATH", "C:\\PowerShell\\7\\Modules");

        var prepared = V59BackupRestoreDrillIntegrationTest.prepareScript(child, true);

        assertThat(prepared.environment().get("PSMODULEPATH")).isNull();
    }

    @Test
    void pwshRetainsInheritedModulePath() throws IOException {
        var child = new ProcessBuilder("tools/backup-system.ps1");
        child.environment().put("PSModulePath", "/opt/powershell/Modules");

        var prepared = V59BackupRestoreDrillIntegrationTest.prepareScript(child, false);

        assertThat(prepared.command().getFirst()).isEqualTo("pwsh");
        assertThat(prepared.environment().get("PSModulePath")).isEqualTo("/opt/powershell/Modules");
    }
}
