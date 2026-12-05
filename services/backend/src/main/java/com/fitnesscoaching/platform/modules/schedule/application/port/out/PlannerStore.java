package com.fitnesscoaching.platform.modules.schedule.application.port.out;
import java.util.*; import java.time.*;
public interface PlannerStore {
 record Metadata(UUID id,String title) {}
 record Receipt(String request,String response) {}
 Metadata metadata(UUID student,LocalDate date,String timezone);
 UUID append(UUID student,UUID actor,LocalDate date,String timezone,String title,String commandKey,String operation);
 UUID appendApproval(UUID student,UUID actor,LocalDate date,String timezone,String title,String key,UUID proposal);
 Receipt receipt(UUID actor,String commandKey);
 void receipt(UUID actor,String commandKey,String request,String response);
}
