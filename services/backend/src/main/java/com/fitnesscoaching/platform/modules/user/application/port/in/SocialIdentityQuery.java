package com.fitnesscoaching.platform.modules.user.application.port.in;
import java.util.List;import java.util.UUID;
/** Minimal identity projection for social discovery; no profile/health/email disclosure. */
public interface SocialIdentityQuery {
 record Person(UUID id,String displayName) {}
 List<Person> search(String query);
 Person person(UUID id);
}
