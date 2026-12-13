package com.fitnesscoaching.platform.modules.user.application.port.in;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
/** Minimal identity projection for social discovery; no profile/health/email disclosure. */
public interface SocialIdentityQuery {
 record Person(UUID id,String displayName,boolean canCoach) { public Person(UUID id,String displayName){this(id,displayName,false);} }
 List<Person> search(String query);
 Person person(UUID id);
 /** Message rows show only names and need no capability enrichment. */
 Map<UUID,String> displayNames(Collection<UUID> ids);
 default Map<UUID, Person> persons(Collection<UUID> ids) {
  if (ids == null || ids.isEmpty()) return Map.of();
  Map<UUID, Person> map = new LinkedHashMap<>();
  for (UUID id : ids) {
   if (id != null && !map.containsKey(id)) map.put(id, person(id));
  }
  return map;
 }
}
