package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.exercise.application.service.CuratedCatalogDataset;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import java.nio.file.Path;
import static org.assertj.core.api.Assertions.assertThat;

class CuratedCatalogDatasetTest {
    @Test void allCommittedAssetsDecodeAndMatchTheirLicensesChecksumsAndStableIds() throws Exception {
        var dataset=CuratedCatalogDataset.load(Path.of("../../data/exercise-catalog/tamadu"),new ObjectMapper());
        assertThat(dataset.entries()).hasSize(42);
        assertThat(dataset.entries().stream().mapToInt(e->e.assets().size()).sum()).isEqualTo(79);
    }
}
