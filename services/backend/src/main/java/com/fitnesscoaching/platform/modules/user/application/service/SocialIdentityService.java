package com.fitnesscoaching.platform.modules.user.application.service;
import com.fitnesscoaching.platform.modules.user.application.port.in.*;
import org.springframework.jdbc.core.JdbcTemplate;import org.springframework.stereotype.Service;import java.util.*;
@Service public class SocialIdentityService implements SocialIdentityQuery {
 private final JdbcTemplate db;private final AccountErasureFence accounts;private final com.fitnesscoaching.platform.modules.user.application.port.out.CoachingAuthorityQuery capabilities;
 public SocialIdentityService(JdbcTemplate db,AccountErasureFence accounts,com.fitnesscoaching.platform.modules.user.application.port.out.CoachingAuthorityQuery capabilities){this.db=db;this.accounts=accounts;this.capabilities=capabilities;}
 public List<Person> search(String query){
  String q=query==null?"":query.trim();if(q.length()<3||q.length()>160)return List.of();
  List<UUID> ids=db.query("SELECT id FROM fitness.users WHERE status='ACTIVE' AND (lower(email)=lower(?) OR position(lower(?) in lower(display_name))>0) ORDER BY display_name,id LIMIT 30",(r,n)->r.getObject(1,UUID.class),q,q);
  Set<UUID> active=accounts.activeUserIdsWithoutErasure(ids);
  Map<UUID,Person> all=persons(ids.stream().filter(active::contains).limit(20).toList());
  return ids.stream().filter(all::containsKey).map(all::get).toList();
 }
 public Person person(UUID id){return persons(List.of(id)).get(id);}
 public Map<UUID,String> displayNames(Collection<UUID> ids){
  Map<UUID,String> names=new LinkedHashMap<>();
  project(ids,false).forEach((id,person)->names.put(id,person.displayName()));
  return names;
 }
 public Map<UUID, Person> persons(Collection<UUID> ids){return project(ids,true);}
 private Map<UUID, Person> project(Collection<UUID> ids,boolean withCapability){
  if(ids==null||ids.isEmpty())return Map.of();
  List<UUID> distinct=ids.stream().filter(Objects::nonNull).distinct().toList();
  if(distinct.isEmpty())return Map.of();
  Set<UUID> active=accounts.activeUserIdsWithoutErasure(distinct);
  Map<UUID,Person> result=new LinkedHashMap<>();
  for(UUID id:distinct){
   if(!active.contains(id))result.put(id,new Person(id,"Tài khoản không hoạt động"));
  }
  Map<UUID,Boolean> eligibility=withCapability?capabilities.canCoachAll(active):Map.of();
  UUID[] activeArray=active.toArray(UUID[]::new);
  if(activeArray.length>0){
   db.query("SELECT id,display_name FROM fitness.users WHERE id = ANY(?)",rs->{
    UUID id=rs.getObject("id",UUID.class);
    result.put(id,new Person(id,rs.getString("display_name"),Boolean.TRUE.equals(eligibility.get(id))));
   },(Object)activeArray);
  }
  for(UUID id:active){result.putIfAbsent(id,new Person(id,"Người dùng"));}
  return result;
 }
}
