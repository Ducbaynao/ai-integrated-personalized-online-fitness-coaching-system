package com.fitnesscoaching.platform.modules.exercise.application.service;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.*;

/** Offline validation is deliberately completed before opening any import transaction. */
public record CuratedCatalogDataset(String version, List<Entry> entries) {
    public static final String COLLECTION = "GYMSTAR_CURATED_42";
    public record Asset(JsonNode metadata, byte[] bytes) {}
    public record Entry(JsonNode data, String hash, List<Asset> assets) {
        public String key() { return data.path("key").asText(); }
        public UUID exerciseId() { return id(key()); }
        public UUID variationId() { return id(key()+":default"); }
    }
    public static UUID id(String key) {
        return UUID.nameUUIDFromBytes(("gymstar:curated:"+key).getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }
    public static String sha(byte[] bytes) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (Exception e) { throw new IllegalStateException(e); }
    }
    public static CuratedCatalogDataset load(Path directory, ObjectMapper mapper) throws Exception {
        Path root=directory.toRealPath(), catalogRoot=root.getParent();
        var manifest=mapper.readTree(Files.readAllBytes(root.resolve("manifest.json")));
        byte[] json=Files.readAllBytes(root.resolve("exercises.json"));
        require(COLLECTION.equals(manifest.path("collection").asText()),"Unknown collection");
        require(sha(json).equals(manifest.path("exercisesSha256").asText()),"Dataset checksum mismatch");
        var rows=mapper.readTree(json);
        require(rows.isArray() && rows.size()==42,"Expected exactly 42 curated entries");
        Set<String> expected=new HashSet<>();
        for(int id:new int[]{73,75,538,537,129,135,1689,355,1117,310,81,83,184,222,567,543,348,1882,487,92,91,272,208,805,1185,1336,615,371,507,366,294,203,257,206,1620,1551,475,167,458,1104,1574}) expected.add("tamadu:"+id);
        expected.add("gymstar:incline-treadmill-walking");
        var originals=mapper.readTree(Files.readAllBytes(root.resolve("source/catalog.json"))).path("exercises");
        Map<String,String> names=new HashMap<>();
        originals.forEach(v->names.put("tamadu:"+v.path("id").asInt(),v.path("n").path("en").asText()));
        List<Entry> entries=new ArrayList<>(); Set<String> paths=new HashSet<>(),hashes=new HashSet<>();
        long total=0; int count=0;
        for(var row:rows) {
            String key=row.path("key").asText();
            require(expected.remove(key),"Unexpected or duplicate source key: "+key);
            require(id(key).toString().equals(row.path("exerciseId").asText()) && id(key+":default").toString().equals(row.path("variationId").asText()),"Internal mapping differs: "+key);
            require(!row.path("name").asText().isBlank() && row.path("name").asText().length()<=180,"Invalid name");
            if(key.startsWith("tamadu:")) require(row.path("name").asText().equals(names.get(key)),"Original name differs: "+key);
            require(row.path("equipment").isArray() && !row.path("equipment").isEmpty(),"Equipment is required");
            require(Set.of("chest","back","shoulders","arms","legs","bodyweight_cardio").contains(row.path("group").asText()),"Invalid browsing group");
            if(key.equals("tamadu:1620")) require(row.path("equipment").size()==1 && row.path("equipment").get(0).asText().equals("Dumbbell"),"Calf raise must retain dumbbells");
            require(row.path("images").isArray() && !row.path("images").isEmpty(),"Missing image: "+key);
            List<Asset> assets=new ArrayList<>();int order=0;
            for(var a:row.path("images")) {
                require(a.path("order").asInt(-1)==order++,"Invalid image order");
                require(Set.of("start","end","single").contains(a.path("role").asText()) || a.path("role").asText().matches("step-[1-9][0-9]*"),"Invalid image role");
                String license=a.path("license").asText();
                require(Set.of("CC-BY-SA-4.0","CC-BY-4.0","CC0-1.0").contains(license),"Unsupported license");
                String source=a.path("source").asText();
                require(Map.of("tamadu","CC-BY-SA-4.0","raturi","CC-BY-4.0","open-exercise-illustrations","CC0-1.0").getOrDefault(source,"").equals(license),"Source/license mismatch");
                if(!source.equals("tamadu")) require(Files.isRegularFile(catalogRoot.resolve("supplemental/ATTRIBUTION.md")) && Files.isRegularFile(catalogRoot.resolve("supplemental/LICENSE.md")),"Missing supplemental notices");
                require(a.path("licenseUrl").asText().startsWith("https://creativecommons.org/") && !a.path("credit").asText().isBlank() && !a.path("changes").asText().isBlank() && a.path("url").asText().startsWith("https://"),"Missing provenance");
                Path path=root.resolve(a.path("path").asText()).normalize().toRealPath();
                require(path.startsWith(catalogRoot) && paths.add(path.toString()),"Unsafe or duplicate image path");
                byte[] bytes=Files.readAllBytes(path);String checksum=sha(bytes);
                require(checksum.equals(a.path("sha256").asText()) && hashes.add(checksum),"Checksum mismatch or duplicate image");
                require(bytes.length==a.path("bytes").asLong(),"Image byte count mismatch");
                ExerciseImageValidation.validate(bytes,path.getFileName().toString());
                var decoded=javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(bytes));
                require(decoded.getWidth()==a.path("width").asInt() && decoded.getHeight()==a.path("height").asInt(),"Image dimensions mismatch");
                assets.add(new Asset(a,bytes));total+=bytes.length;count++;
            }
            entries.add(new Entry(row,sha(mapper.writeValueAsBytes(row)),List.copyOf(assets)));
        }
        require(expected.isEmpty() && count==manifest.path("imageCount").asInt() && total==manifest.path("totalImageBytes").asLong(),"Manifest totals differ");
        require(Files.isRegularFile(root.resolve("ATTRIBUTION.md")) && Files.isRegularFile(root.resolve("LICENSE.md")),"Missing license notices");
        return new CuratedCatalogDataset(manifest.path("version").asText(),List.copyOf(entries));
    }
    private static void require(boolean condition,String message) { if(!condition) throw new IllegalArgumentException(message); }
}
