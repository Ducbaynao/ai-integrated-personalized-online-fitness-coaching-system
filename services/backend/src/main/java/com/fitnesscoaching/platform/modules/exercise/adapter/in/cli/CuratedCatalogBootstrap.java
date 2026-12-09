package com.fitnesscoaching.platform.modules.exercise.adapter.in.cli;

import com.fitnesscoaching.platform.modules.exercise.application.service.CuratedCatalogDataset;
import com.fitnesscoaching.platform.modules.exercise.application.service.CuratedCatalogImporter;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;
import java.nio.file.Path;

/** Opt-in command only; ordinary application startup never seeds content. */
@Component
@ConditionalOnProperty(name="gymstar.catalog.bootstrap.enabled",havingValue="true")
public class CuratedCatalogBootstrap implements ApplicationRunner {
    private final CuratedCatalogImporter importer;
    private final ObjectMapper mapper;
    private final Environment env;
    private final ConfigurableApplicationContext context;
    public CuratedCatalogBootstrap(CuratedCatalogImporter importer,ObjectMapper mapper,Environment env,ConfigurableApplicationContext context) {
        this.importer=importer;this.mapper=mapper;this.env=env;this.context=context;
    }
    @Override public void run(ApplicationArguments args) throws Exception {
        if(java.util.Arrays.asList(env.getActiveProfiles()).contains("prod") || java.util.Arrays.asList(env.getActiveProfiles()).contains("production"))
            throw new IllegalStateException("Catalog CLI is restricted to explicitly prepared non-production environments");
        var dataset=CuratedCatalogDataset.load(Path.of(env.getRequiredProperty("gymstar.catalog.bootstrap.directory")),mapper);
        boolean dry=env.getProperty("gymstar.catalog.bootstrap.dry-run",Boolean.class,true);
        var results=importer.run(dataset,dry);
        System.out.println(mapper.writeValueAsString(java.util.Map.of("datasetVersion",dataset.version(),"dryRun",dry,"results",results)));
        int code=results.stream().anyMatch(r->r.outcome().equals("ADMIN_OVERRIDE_PRESERVED"))?2:0;
        System.exit(SpringApplication.exit(context,()->code));
    }
}
