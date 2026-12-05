package com.fitnesscoaching.platform.modules.nutrition;
import java.util.Locale;
public final class NutritionCatalogProvenance {
    private NutritionCatalogProvenance() {}
    public record Assessment(String status,String label) {}
    public static Assessment assess(String name,String source,String release,String version,String url,long fdcId,String dataType,java.time.LocalDate date) {
        String markers=String.join(" ",safe(name),safe(source),safe(release),safe(version)).toUpperCase(Locale.ROOT);
        if(markers.contains("SYNTHETIC") || markers.matches(".*NOT[- _]+USDA.*") || markers.matches(".*(?:QA|TEST)[- _]+ONLY.*"))
            return new Assessment("SYNTHETIC","Dữ liệu kiểm thử — không phải nguồn USDA");
        if(blank(source)||blank(release)||blank(version)||blank(url)||date==null)
            return new Assessment("MISSING","Thiếu thông tin nguồn — chưa xác minh");
        boolean exactUrl=("https://fdc.nal.usda.gov/food-details/"+fdcId+"/nutrients").equals(url)
            || ("https://api.nal.usda.gov/fdc/v1/food/"+fdcId).equals(url);
        if(!exactUrl || !"Foundation".equals(dataType) || !"USDA FoodData Central".equals(source))
            return new Assessment("CONFLICT","Thông tin nguồn mâu thuẫn — cần kiểm tra");
        return new Assessment("DECLARED","USDA FoodData Central · nguồn khai báo, chưa xác minh");
    }
    private static boolean blank(String s) { return s==null||s.isBlank(); }
    private static String safe(String s) { return s==null?"":s; }
}
