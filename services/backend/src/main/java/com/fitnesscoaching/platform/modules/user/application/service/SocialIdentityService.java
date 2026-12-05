package com.fitnesscoaching.platform.modules.user.application.service;
import com.fitnesscoaching.platform.modules.user.application.port.in.*;
import org.springframework.jdbc.core.JdbcTemplate;import org.springframework.stereotype.Service;import java.util.*;
@Service public class SocialIdentityService implements SocialIdentityQuery {
 private final JdbcTemplate db;private final AccountErasureFence accounts;
 public SocialIdentityService(JdbcTemplate db,AccountErasureFence accounts){this.db=db;this.accounts=accounts;}
 public List<Person> search(String query){String q=query==null?"":query.trim();if(q.length()<3||q.length()>160)return List.of();return db.query("SELECT id,display_name FROM fitness.users WHERE status='ACTIVE' AND (lower(email)=lower(?) OR position(lower(?) in lower(display_name))>0) ORDER BY display_name,id LIMIT 30",(r,n)->new Person(r.getObject(1,UUID.class),r.getString(2)),q,q).stream().filter(p->accounts.isActiveWithoutErasure(p.id())).limit(20).toList();}
 public Person person(UUID id){if(!accounts.isActiveWithoutErasure(id))return new Person(id,"Tài khoản không hoạt động");var rows=db.query("SELECT display_name FROM fitness.users WHERE id=?",(r,n)->new Person(id,r.getString(1)),id);return rows.isEmpty()?new Person(id,"Người dùng"):rows.getFirst();}
}
