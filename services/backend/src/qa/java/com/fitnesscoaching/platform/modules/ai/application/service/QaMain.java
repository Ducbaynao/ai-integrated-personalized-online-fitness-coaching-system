package com.fitnesscoaching.platform.modules.ai.application.service;
import com.fitnesscoaching.platform.FitnessCoachingBackendApplication;
import org.springframework.boot.SpringApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import jakarta.servlet.http.*;
import java.util.*;
import java.sql.*;
import java.io.*;

public final class QaMain {
    static String key;
    static int port;

    public static void main(String[] args)throws Exception {
        if(args.length!=0 || !"synthetic".equals(System.getenv("CHAT_QA")) ||
            System.getenv().keySet().stream().anyMatch(k->k.matches("(?i)(SPRING_.*|.*PROVIDER.*|.*API_KEY|DATABASE_.*|AI_.*|.*PROXY|SERVER_.*)")))
            throw new IllegalStateException("QA isolation");
        var in=new BufferedReader(new InputStreamReader(System.in));
        int postgres=Integer.parseInt(in.readLine()), backend=Integer.parseInt(in.readLine());
        port=Integer.parseInt(in.readLine());
        String password=in.readLine(), marker=in.readLine(), jwt=in.readLine();
        key=in.readLine();
        if(List.of(port,backend,postgres).stream().anyMatch(p->p<10240||p>65535) ||
           List.of(password,marker,jwt,key).stream().anyMatch(v->!v.matches("[a-f0-9]{64}")))
            throw new IllegalArgumentException("QA configuration");
        String url="jdbc:postgresql://127.0.0.1:"+postgres+"/chat_qa";
        Class.forName("org.postgresql.Driver");
        try(var c=DriverManager.getConnection(url,"qa_owner",password);var st=c.createStatement();
            var rows=st.executeQuery("select nonce from public.synthetic_marker where current_database()='chat_qa'")){
            if(!rows.next()||!marker.equals(rows.getString(1)))throw new IllegalStateException("QA database");
        }
        System.setProperty("spring.datasource.url",url);
        System.setProperty("spring.datasource.username","qa_owner");
        System.setProperty("spring.datasource.password",password);
        System.setProperty("auth.jwt.secret",jwt);
        var app=new SpringApplication(FitnessCoachingBackendApplication.class,QaMain.class);
        app.addInitializers(ctx->{
            if(!Arrays.equals(ctx.getEnvironment().getActiveProfiles(),new String[]{"synthetic"}))
                throw new IllegalStateException("QA profile");
        });
        if(org.springframework.util.ClassUtils.isPresent(QaMain.class.getPackageName()+".QaPlans",QaMain.class.getClassLoader()))
            System.setProperty("ai.workflow.dated-planner-apply-enabled","true");
        try(var ctx=app.run("--spring.config.location=classpath:/application.yml","--server.port="+backend,
            "--server.address=127.0.0.1","--spring.profiles.active=synthetic","--ai.service.mode=simulated",
            "--ai.service.base-url=http://127.0.0.1:"+port,"--app.scheduling.enabled=false",
            "--VERIFICATION_EMAIL_MODE=smtp","--spring.mail.host=127.0.0.1","--spring.mail.port=1",
            "--VERIFICATION_EMAIL_FROM=qa@example.invalid","--SMTP_AUTH=false","--management.health.mail.enabled=false",
            "--account.erasure.worker-enabled=false","--ai.agent.enabled=true","--ai.workflow.hybrid-mode=OFF")){
            in.readLine();
        }
    }
    interface Extension {
        ContextPreview preview(JdbcTemplate db,PlatformTransactionManager tm,ContextInterpreter interpreter);
        boolean allowed(String method,String path);
    }
    @org.springframework.beans.factory.annotation.Autowired(required=false)
    Extension extension;

    @Bean ContextPreview qaPreview(JdbcTemplate db,PlatformTransactionManager tm){
        return extension==null?new QaPreview(db,tm,new ContextInterpreter(port,key)):extension.preview(db,tm,new ContextInterpreter(port,key));
    }
    @Bean FilterRegistrationBean<jakarta.servlet.Filter> qaBoundary(org.springframework.security.oauth2.jwt.JwtDecoder decoder,JdbcTemplate db){
        var bean=new FilterRegistrationBean<jakarta.servlet.Filter>();
        bean.setOrder(Integer.MIN_VALUE);
        bean.setFilter((request,response,chain)->{
            var req=(HttpServletRequest)request;
            if(req.getMethod().equals("POST") && req.getRequestURI().endsWith("/turns")
                && (req.getContentLengthLong()<0 || req.getContentLengthLong()>8192)){
                ((HttpServletResponse)response).sendError(400);return;
            }
            String path=req.getRequestURI();
            if(req.getMethod().equals("GET")&&path.equals("/actuator/health")){
                chain.doFilter(request,response);return;
            }
            String bearer=req.getHeader("Authorization");
            if(bearer==null||!bearer.startsWith("Bearer ")){((HttpServletResponse)response).sendError(401);return;}
            QaSession session;
            try{
                var jwt=decoder.decode(bearer.substring(7));
                session=new QaSession(UUID.fromString(jwt.getId()),UUID.fromString(jwt.getSubject()),
                    UUID.fromString(jwt.getClaimAsString("qa_subject")));
                req.setAttribute(QaSession.ATTRIBUTE,session);
                if(jwt.getExpiresAt()==null||!jwt.getExpiresAt().isAfter(java.time.Instant.now())||!session.valid(db,false)){
                    ((HttpServletResponse)response).sendError(401);return;
                }
            }catch(org.springframework.security.oauth2.jwt.JwtException|IllegalArgumentException ex){
                ((HttpServletResponse)response).sendError(401);return;
            }
            var res=(HttpServletResponse)response;
            if(path.equals("/qa/session")&&req.getMethod().equals("GET")){
                res.setStatus(204);return;
            }
            if(path.equals("/qa/session/logout")&&req.getMethod().equals("POST")){
                db.update("update public.qa_session set revoked=true where id=?",session.id());
                res.setStatus(204);return;
            }
            if("OFFLINE".equals(System.getenv("QA_BLOCKS"))&&req.getMethod().equals("POST")&&path.endsWith("/turns")){
                res.sendError(403);return;
            }
            if((extension!=null && session.actor().equals(session.subject()) && extension.allowed(req.getMethod(),path)) ||
                (req.getMethod().equals("GET") && path.matches("/api/v1/ai/conversations(?:/[a-f0-9-]{36})?")) ||
                (req.getMethod().equals("POST") && path.matches("/api/v1/ai/conversations(?:/[a-f0-9-]{36}/turns(?:/[a-f0-9-]{36}/cancel)?)?")))
            {
                var buffer=new org.springframework.web.util.ContentCachingResponseWrapper(res);
                chain.doFilter(request,buffer);
                if(session.valid(db,false))buffer.copyBodyToResponse();
                else if(!res.isCommitted()){res.reset();res.setStatus(401);}
            }
            else ((HttpServletResponse)response).sendError(403);
        });
        return bean;
    }
}
