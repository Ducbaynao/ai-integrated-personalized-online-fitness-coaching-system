package com.fitnesscoaching.platform;

import java.io.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import org.springframework.boot.SpringApplication;
import com.fitnesscoaching.platform.modules.ai.application.service.InteractiveHost;

/** Test-only independent JVM, same database as the parent Testcontainer. */
public final class PreviewProcess implements AutoCloseable {
    private final Process child;
    final int port;
    long pid(){return child.pid();}
    PreviewProcess(String url,String user,String password)throws Exception{
        String cp=System.getProperty("surefire.test.class.path",System.getProperty("java.class.path"));
        var argFile=java.nio.file.Files.createTempFile(java.nio.file.Path.of("target"),"preview-",".args");
        java.nio.file.Files.writeString(argFile,"-cp \""+cp.replace('\\','/')+"\" "+PreviewProcess.class.getName());
        var builder=new ProcessBuilder(System.getProperty("java.home")+"/bin/java","@"+argFile.toAbsolutePath());
        builder.environment().keySet().removeIf(k->!Set.of("PATH","SYSTEMROOT","TEMP","TMP","WINDIR","USERPROFILE").contains(k.toUpperCase(Locale.ROOT)));
        child=builder.redirectErrorStream(true).start();
        var writer=child.outputWriter();
        writer.write(url+"\n"+user+"\n"+password+"\n");writer.flush();
        var lines=child.inputReader();
        var ready=new java.util.concurrent.CompletableFuture<Integer>();
        Thread.startVirtualThread(()->{
            try{
                String line;
                while((line=lines.readLine())!=null){
                    if(line.startsWith("PREVIEW_READY "))ready.complete(Integer.parseInt(line.substring(14)));
                    if(line.startsWith("QA_DIAG") || line.contains("SQLState:") || line.contains("SQLSTATE"))System.out.println(line.substring(Math.max(0,line.length()-22)));
                    if(line.contains("Caused by: "))System.out.println("QA_BOOT "+line.split(":")[1].strip().split(" ")[0]);
                }
                ready.completeExceptionally(new IOException("Boot exited"));
            }catch(IOException e){ready.completeExceptionally(e);}
        });
        try{port=ready.get(80,TimeUnit.SECONDS);}
        catch(Exception failure){close();throw failure;}
    }
    public void close()throws Exception{
        try{child.getOutputStream().close();}
        finally{if(!child.waitFor(15,TimeUnit.SECONDS))child.destroyForcibly().waitFor();}
    }
    public static void main(String[] args)throws Exception{
        var input=new BufferedReader(new InputStreamReader(System.in));
        var url=input.readLine();
        if(!url.matches("jdbc:postgresql://(localhost|127[.]0[.]0[.]1):[0-9]+/wf24_plan_range_accept_it.*"))throw new IllegalArgumentException();
        System.setProperty("spring.datasource.url",url);
        System.setProperty("spring.datasource.username",input.readLine());
        System.setProperty("spring.datasource.password",input.readLine());
        try(var c=java.sql.DriverManager.getConnection(url,System.getProperty("spring.datasource.username"),System.getProperty("spring.datasource.password"))){
            if(!c.isValid(3))throw new IllegalStateException();
        }catch(java.sql.SQLException e){System.out.println("QA_DIAG sqlstate="+e.getSQLState());throw e;}
        System.setProperty("spring.datasource.driver-class-name","org.postgresql.Driver");
        System.setProperty("spring.jpa.database-platform","org.hibernate.dialect.PostgreSQLDialect");
        var boot=new SpringApplication(FitnessCoachingBackendApplication.class,AiPlanRangeAcceptIntegrationTest.PreviewConfig.class);
        try(var context=boot.run("--server.port=0","--server.address=127.0.0.1","--spring.profiles.active=test",
                "--spring.flyway.enabled=false","--spring.jpa.hibernate.ddl-auto=validate",
                "--spring.datasource.hikari.connection-init-sql=SET search_path TO fitness, public;",
                "--ai.service.mode=simulated","--ai.service.base-url=http://127.0.0.1:1","--ai.agent.enabled=true",
                "--qa.preview.test=true","--app.scheduling.enabled=false","--account.erasure.worker-enabled=false")){
            context.getBean(InteractiveHost.class).start(0);
            System.out.println("PREVIEW_READY "+context.getEnvironment().getProperty("local.server.port"));
            input.readLine();
        }
    }
}
