package com.fitnesscoaching.platform.modules.ai.application.service;

import java.lang.reflect.Type;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpInputMessage;
import org.springframework.http.HttpStatus;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.RequestBodyAdviceAdapter;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService;

/** Check the same template version the transactional Apply command will require. */
@org.springframework.core.annotation.Order(0)
@ControllerAdvice
class QaApplyGuard extends RequestBodyAdviceAdapter {
    private final MonthlyPlannerService planner;
    QaApplyGuard(MonthlyPlannerService planner){this.planner=planner;}
    @org.springframework.web.bind.annotation.ExceptionHandler(ResponseStatusException.class)
    org.springframework.http.ResponseEntity<Void> status(ResponseStatusException error){
        return org.springframework.http.ResponseEntity.status(error.getStatusCode()).build();
    }
    @Override public boolean supports(MethodParameter parameter, Type type, Class<? extends HttpMessageConverter<?>> converter){
        return type==MonthlyPlannerService.Apply.class;
    }
    @Override public Object afterBodyRead(Object body,HttpInputMessage input,MethodParameter parameter,
            Type type,Class<? extends HttpMessageConverter<?>> converter){
        var command=(MonthlyPlannerService.Apply)body;
        var req=((ServletRequestAttributes)RequestContextHolder.currentRequestAttributes()).getRequest();
        var session=(QaSession)req.getAttribute(QaSession.ATTRIBUTE);
        for(var plan:planner.templates(session.actor(),true)){
            if(!req.getRequestURI().endsWith("/"+plan.id()+"/apply-range")||plan.startDate()==null||
                    command.startDate()==null||plan.sourceMetadata()==null||
                    !(plan.sourceMetadata().get("busyDays") instanceof List<?> busy))continue;
            long shift=ChronoUnit.DAYS.between(plan.startDate(),command.startDate());
            for(var entry:plan.days().entrySet()){
                if(!entry.getValue().exercises().isEmpty()&&busy.contains(LocalDate.parse(entry.getKey()).plusDays(shift).getDayOfWeek().getValue()))
                    throw new ResponseStatusException(HttpStatus.CONFLICT,"Ngày tập trùng ngày bận.");
            }
        }
        return body;
    }
}
