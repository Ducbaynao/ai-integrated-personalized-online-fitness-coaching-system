package com.fitnesscoaching.platform.modules.nutrition;
import org.junit.jupiter.api.Test;
import java.time.LocalDate;
import static org.assertj.core.api.Assertions.*;
class NutritionCatalogProvenanceTest {
 private NutritionCatalogProvenance.Assessment assess(String name,String release,String source,String url) {
   return NutritionCatalogProvenance.assess(name,source,release,"1",url,123,"Foundation",LocalDate.of(2026,12,4));
 }
 @Test void syntheticMetadataOverridesDefaultUsdaSourceWithoutMutatingHistory() {
   assertThat(assess("Rice","QA-ONLY-SYNTHETIC-NOT-USDA","USDA FoodData Central","https://fdc.nal.usda.gov/food-details/123/nutrients").status()).isEqualTo("SYNTHETIC");
   assertThat(assess("SYNTHETIC NOT USDA","2026","USDA FoodData Central","https://fdc.nal.usda.gov/food-details/123/nutrients").status()).isEqualTo("SYNTHETIC");
 }
 @Test void metadataIsADeclarationAndMissingOrConflictNeverMeansVerified() {
   assertThat(assess("Rice","2026","USDA FoodData Central","https://fdc.nal.usda.gov/food-details/123/nutrients").status()).isEqualTo("DECLARED");
   assertThat(assess("Rice","2026",null,"https://fdc.nal.usda.gov/food-details/123/nutrients").status()).isEqualTo("MISSING");
   assertThat(assess("Rice","2026","USDA FoodData Central","https://example.invalid/").status()).isEqualTo("CONFLICT");
 }
 @Test void sourceAssessmentSurvivesCommandReceiptRoundTrip() throws Exception {
   var mapper=tools.jackson.databind.json.JsonMapper.builder()
     .enable(tools.jackson.databind.DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build();
   var id=java.util.UUID.randomUUID();
   var food=new NutritionCatalogService.Food(id,123,"Foundation","USDA FoodData Central","QA-ONLY-SYNTHETIC-NOT-USDA",LocalDate.of(2026,12,4),"DRAFT",0,id,1,"Synthetic",null,java.math.BigDecimal.ZERO,null,null,"qa-1","https://fdc.nal.usda.gov/food-details/123/nutrients",java.util.List.of());
   String json=mapper.writeValueAsString(food);
   assertThat(mapper.readTree(json).path("sourceAssessment").path("status").asString()).isEqualTo("SYNTHETIC");
   assertThat(mapper.readValue(json,NutritionCatalogService.Food.class)).isEqualTo(food);
 }

}
